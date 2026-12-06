import { useState, useEffect } from 'react';
import Sidebar from './components/Sidebar';
import ChatInterface from './components/ChatInterface';
import { api } from './api';
import './App.css';

const POLL_INTERVAL_MS = 5000;

function App() {
  const [conversations, setConversations] = useState([]);
  const [currentConversationId, setCurrentConversationId] = useState(null);
  const [currentConversation, setCurrentConversation] = useState(null);
  // Conversation whose answer is streaming in this page (null if none)
  const [loadingConversationId, setLoadingConversationId] = useState(null);


  const loadConversations = async () => {
    try {
      const convs = await api.listConversations();
      setConversations(convs);
    } catch (error) {
      console.error('Failed to load conversations:', error);
    }
  };

  // isActive: false once the user has moved to another conversation, so a late reply is dropped
  const loadConversation = async (id, isActive = () => true) => {
    try {
      const conv = await api.getConversation(id);
      if (isActive()) setCurrentConversation(conv);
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
    if (!currentConversationId) return;
    let active = true;
    loadConversation(currentConversationId, () => active);
    return () => { active = false; };
  }, [currentConversationId]);

  // Until the selected conversation arrives, show a loading state instead of the previous one
  const conversationLoading = currentConversationId !== null && currentConversation?.id !== currentConversationId;

  // A question without an answer (page reloaded or conversation changed mid-run). The backend
  // says whether the council is still running it: if so, poll our own backend (no OpenRouter
  // requests) until the answer is saved; if not, the run stopped without saving (e.g. restart).
  const awaitingAnswer = currentConversation?.messages.at(-1)?.role === 'user';
  const councilRunning = awaitingAnswer && currentConversation.running;
  const pendingStatus = !awaitingAnswer ? null : councilRunning ? 'waiting' : 'failed';

  useEffect(() => {
    if (!councilRunning) return;
    let active = true;
    const interval = setInterval(() => {
      loadConversation(currentConversationId, () => active);
      loadConversations(); // keeps the sidebar's message count in step
    }, POLL_INTERVAL_MS);
    return () => { active = false; clearInterval(interval); };
  }, [councilRunning, currentConversationId]);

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
        conversation={conversationLoading ? null : currentConversation}
        conversationLoading={conversationLoading}
        onSendMessage={handleSendMessage}
        isLoading={loadingConversationId === currentConversationId}
        pendingStatus={pendingStatus}
      />
    </div>
  );
}

export default App;
