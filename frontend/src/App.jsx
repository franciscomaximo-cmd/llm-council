import { useState, useEffect } from 'react';
import Sidebar from './components/Sidebar';
import ChatInterface from './components/ChatInterface';
import { api } from './api';
import './App.css';

const POLL_INTERVAL_MS = 5000;
const PENDING_TIMEOUT_MS = 5 * 60 * 1000; // after this, assume the run was interrupted

function App() {
  const [conversations, setConversations] = useState([]);
  const [currentConversationId, setCurrentConversationId] = useState(null);
  const [currentConversation, setCurrentConversation] = useState(null);
  // Conversation whose answer is streaming in this page (null if none)
  const [loadingConversationId, setLoadingConversationId] = useState(null);

  // Conversation whose pending question passed PENDING_TIMEOUT_MS (null if none)
  const [timedOutConversationId, setTimedOutConversationId] = useState(null);

  const loadConversations = async () => {
    try {
      const convs = await api.listConversations();
      setConversations(convs);
    } catch (error) {
      console.error('Failed to load conversations:', error);
    }
  };

  const loadConversation = async (id) => {
    try {
      const conv = await api.getConversation(id);
      setCurrentConversation(conv);
    } catch (error) {
      console.error('Failed to load conversation:', error);
    }
  };

  // Load conversations on mount
  useEffect(() => {
    loadConversations();
  }, []);

  // Load conversation details when selected
  useEffect(() => {
    if (currentConversationId) {
      loadConversation(currentConversationId);
    }
  }, [currentConversationId]);

  // A question without an answer (page reloaded or conversation changed mid-run): the backend
  // keeps working and saves the answer, so poll our own backend (no OpenRouter requests) until it lands.
  const lastMessage = currentConversation?.messages.at(-1);
  const awaitingAnswer = lastMessage?.role === 'user';
  const askedAt = lastMessage?.created_at; // missing on messages saved before this feature
  const pendingStatus = !awaitingAnswer
    ? null
    : timedOutConversationId === currentConversationId ? 'timeout' : 'waiting';

  useEffect(() => {
    if (!awaitingAnswer) return;
    const deadline = Date.parse(askedAt) + PENDING_TIMEOUT_MS; // NaN (old message) -> times out at once
    const tick = () => {
      if (Date.now() < deadline) {
        loadConversation(currentConversationId);
        loadConversations(); // keeps the sidebar's message count in step
      } else {
        setTimedOutConversationId(currentConversationId);
        clearInterval(interval);
      }
    };
    const first = setTimeout(tick, 0);
    const interval = setInterval(tick, POLL_INTERVAL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
    };
  }, [awaitingAnswer, askedAt, currentConversationId]);

  const handleNewConversation = async () => {
    try {
      const newConv = await api.createConversation();
      setConversations([
        { id: newConv.id, created_at: newConv.created_at, message_count: 0 },
        ...conversations,
      ]);
      setCurrentConversationId(newConv.id);
    } catch (error) {
      console.error('Failed to create conversation:', error);
    }
  };

  const handleSelectConversation = (id) => {
    setCurrentConversationId(id);
  };

  const handleSendMessage = async (content) => {
    if (!currentConversationId) return;

    const convId = currentConversationId;
    // Create a partial assistant message that will be updated progressively
    const assistantMessage = {
        role: 'assistant',
        stage1: null,
        stage2: null,
        stage3: null,
        metadata: null,
        loading: {
          stage1: false,
          stage2: false,
          stage3: false,
        },
      };
    // Stream updates apply only while this run's in-progress answer is on screen. If the user
    // switched conversation (or came back to a reloaded copy of it), they are ignored and the
    // polling in the effect above shows the saved answer instead.
    const updateStream = (fn) =>
      setCurrentConversation((prev) => (prev?.messages.at(-1) === assistantMessage ? fn(prev) : prev));

    setLoadingConversationId(convId);
    try {
      // Optimistically add the user message and the partial assistant message
      setCurrentConversation((prev) =>
        prev?.id === convId
          ? { ...prev, messages: [...prev.messages, { role: 'user', content }, assistantMessage] }
          : prev
      );

      // Send message with streaming
      await api.sendMessageStream(convId, content, (eventType, event) => {
        switch (eventType) {
          case 'stage1_start':
            updateStream((prev) => {
              const messages = [...prev.messages];
              const lastMsg = messages[messages.length - 1];
              lastMsg.loading.stage1 = true;
              return { ...prev, messages };
            });
            break;

          case 'stage1_complete':
            updateStream((prev) => {
              const messages = [...prev.messages];
              const lastMsg = messages[messages.length - 1];
              lastMsg.stage1 = event.data;
              lastMsg.loading.stage1 = false;
              return { ...prev, messages };
            });
            break;

          case 'stage2_start':
            updateStream((prev) => {
              const messages = [...prev.messages];
              const lastMsg = messages[messages.length - 1];
              lastMsg.loading.stage2 = true;
              return { ...prev, messages };
            });
            break;

          case 'stage2_complete':
            updateStream((prev) => {
              const messages = [...prev.messages];
              const lastMsg = messages[messages.length - 1];
              lastMsg.stage2 = event.data;
              lastMsg.metadata = event.metadata;
              lastMsg.loading.stage2 = false;
              return { ...prev, messages };
            });
            break;

          case 'stage3_start':
            updateStream((prev) => {
              const messages = [...prev.messages];
              const lastMsg = messages[messages.length - 1];
              lastMsg.loading.stage3 = true;
              return { ...prev, messages };
            });
            break;

          case 'stage3_complete':
            updateStream((prev) => {
              const messages = [...prev.messages];
              const lastMsg = messages[messages.length - 1];
              lastMsg.stage3 = event.data;
              lastMsg.loading.stage3 = false;
              return { ...prev, messages };
            });
            break;

          case 'title_complete':
            // Reload conversations to get updated title
            loadConversations();
            break;

          case 'complete':
            // Stream complete, reload conversations list
            loadConversations();
            setLoadingConversationId(null);
            break;

          case 'error':
            console.error('Stream error:', event.message);
            setLoadingConversationId(null);
            break;

          default:
            console.log('Unknown event type:', eventType);
        }
      });
    } catch (error) {
      console.error('Failed to send message:', error);
      // Remove optimistic messages on error (only if they are still the ones on screen)
      updateStream((prev) => ({ ...prev, messages: prev.messages.slice(0, -2) }));
      setLoadingConversationId(null);
    }
  };

  return (
    <div className="app">
      <Sidebar
        conversations={conversations}
        currentConversationId={currentConversationId}
        onSelectConversation={handleSelectConversation}
        onNewConversation={handleNewConversation}
      />
      <ChatInterface
        conversation={currentConversation}
        onSendMessage={handleSendMessage}
        isLoading={loadingConversationId === currentConversationId}
        pendingStatus={pendingStatus}
      />
    </div>
  );
}

export default App;
