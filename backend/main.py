"""FastAPI backend for LLM Council."""

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from typing import List, Dict, Any
import uuid
import json
import asyncio

from . import storage
from .council import run_full_council, generate_conversation_title, stage1_collect_responses, stage2_collect_rankings, stage3_synthesize_final, calculate_aggregate_rankings, incomplete_council_result

app = FastAPI(title="LLM Council API")

# Council runs in progress, by conversation id (see send_message_stream). Also keeps a
# reference to each task so it is not garbage-collected mid-run. In memory: a backend
# restart empties it, which is right, since the restart also stops the runs.
_running_councils: Dict[str, asyncio.Task] = {}

# Enable CORS for local development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class CreateConversationRequest(BaseModel):
    """Request to create a new conversation."""
    pass


class SendMessageRequest(BaseModel):
    """Request to send a message in a conversation."""
    content: str


class ConversationMetadata(BaseModel):
    """Conversation metadata for list view."""
    id: str
    created_at: str
    title: str
    message_count: int


class Conversation(BaseModel):
    """Full conversation with all messages."""
    id: str
    created_at: str
    title: str
    messages: List[Dict[str, Any]]
    running: bool = False  # True while the council is still working on the last question


@app.get("/")
async def root():
    """Health check endpoint."""
    return {"status": "ok", "service": "LLM Council API"}


@app.get("/api/conversations", response_model=List[ConversationMetadata])
async def list_conversations():
    """List all conversations (metadata only)."""
    return storage.list_conversations()


@app.post("/api/conversations", response_model=Conversation)
async def create_conversation(request: CreateConversationRequest):
    """Create a new conversation."""
    conversation_id = str(uuid.uuid4())
    conversation = storage.create_conversation(conversation_id)
    return conversation


@app.get("/api/conversations/{conversation_id}", response_model=Conversation)
async def get_conversation(conversation_id: str):
    """Get a specific conversation with all its messages."""
    conversation = storage.get_conversation(conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return {**conversation, "running": conversation_id in _running_councils}


@app.post("/api/conversations/{conversation_id}/message")
async def send_message(conversation_id: str, request: SendMessageRequest):
    """
    Send a message and run the 3-stage council process.
    Returns the complete response with all stages.
    """
    # Check if conversation exists
    conversation = storage.get_conversation(conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")

    # Check if this is the first message
    is_first_message = len(conversation["messages"]) == 0

    # Add user message
    storage.add_user_message(conversation_id, request.content)

    # If this is the first message, generate a title
    if is_first_message:
        title = await generate_conversation_title(request.content)
        storage.update_conversation_title(conversation_id, title)

    # Run the 3-stage council process
    stage1_results, stage2_results, stage3_result, metadata = await run_full_council(
        request.content
    )

    # Add assistant message with all stages
    storage.add_assistant_message(
        conversation_id,
        stage1_results,
        stage2_results,
        stage3_result
    )

    # Return the complete response with metadata
    return {
        "stage1": stage1_results,
        "stage2": stage2_results,
        "stage3": stage3_result,
        "metadata": metadata
    }


@app.post("/api/conversations/{conversation_id}/message/stream")
async def send_message_stream(conversation_id: str, request: SendMessageRequest):
    """
    Send a message and stream the 3-stage council process.
    Returns Server-Sent Events as each stage completes.
    """
    # Check if conversation exists
    conversation = storage.get_conversation(conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")

    # Check if this is the first message
    is_first_message = len(conversation["messages"]) == 0

    # The council runs in its own task and talks to the stream through a queue.
    # If the page is reloaded or closed, Starlette cancels only the stream: the task
    # carries on and saves the answer, which the page then picks up by polling.
    queue: asyncio.Queue = asyncio.Queue()

    async def run_council():
        try:
            storage.add_user_message(conversation_id, request.content)

            # Title comes from the question's first words (no API call), so set it right away
            if is_first_message:
                title = await generate_conversation_title(request.content)
                storage.update_conversation_title(conversation_id, title)
                await queue.put({'type': 'title_complete', 'data': {'title': title}})

            await queue.put({'type': 'stage1_start'})
            stage1_results = await stage1_collect_responses(request.content)
            await queue.put({'type': 'stage1_complete', 'data': stage1_results})

            # Fewer than 2 answers: skip Stage 2 and the chairman (saves requests on the free plan)
            stage3_result = incomplete_council_result(stage1_results)
            if stage3_result:
                stage2_results = []
            else:
                await queue.put({'type': 'stage2_start'})
                stage2_results, label_to_model = await stage2_collect_rankings(request.content, stage1_results)
                aggregate_rankings = calculate_aggregate_rankings(stage2_results, label_to_model)
                await queue.put({'type': 'stage2_complete', 'data': stage2_results, 'metadata': {'label_to_model': label_to_model, 'aggregate_rankings': aggregate_rankings}})

                await queue.put({'type': 'stage3_start'})
                stage3_result = await stage3_synthesize_final(request.content, stage1_results, stage2_results)
            await queue.put({'type': 'stage3_complete', 'data': stage3_result})

            storage.add_assistant_message(conversation_id, stage1_results, stage2_results, stage3_result)
            await queue.put({'type': 'complete'})

        except Exception as e:
            print(f"Council run failed for conversation {conversation_id}: {e!r}")
            await queue.put({'type': 'error', 'message': str(e)})
        finally:
            await queue.put(None)  # end of stream

    # Registered before the task first runs, so any reader that sees the saved question also sees running=True
    task = asyncio.create_task(run_council())
    _running_councils[conversation_id] = task
    task.add_done_callback(lambda _: _running_councils.pop(conversation_id, None))

    async def event_generator():
        while (event := await queue.get()) is not None:
            yield f"data: {json.dumps(event)}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
        }
    )


class _Tee:
    """Writes to the console and to an open log file (iniciar.bat sets BACKEND_LOG_FILE)."""

    def __init__(self, stream, log_file):
        self.stream, self.log_file = stream, log_file

    def write(self, text):
        # Log file first and flushed at once: closing the backend window kills the process with no cleanup
        self.log_file.write(text)
        self.log_file.flush()
        self.stream.write(text)
        return len(text)

    def flush(self):
        self.stream.flush()
        self.log_file.flush()

    def isatty(self):
        return False  # no ANSI colour codes in the log file


if __name__ == "__main__":
    import os
    import sys
    from datetime import datetime
    import uvicorn

    log_path = os.getenv("BACKEND_LOG_FILE")
    if log_path:
        os.makedirs(os.path.dirname(log_path) or ".", exist_ok=True)
        # Append: earlier runs are kept (_Tee flushes every write)
        log_file = open(log_path, "a", encoding="utf-8")
        log_file.write(f"\n===== Arranque do backend: {datetime.now():%Y-%m-%d %H:%M:%S} =====\n")
        sys.stdout, sys.stderr = _Tee(sys.stdout, log_file), _Tee(sys.stderr, log_file)

    uvicorn.run(app, host="0.0.0.0", port=8001)
