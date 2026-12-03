import './Sidebar.css';

export default function Sidebar({
  conversations,
  currentConversationId,
  onSelectConversation,
  onNewConversation,
}) {
  return (
    <div className="sidebar">
      <div className="sidebar-header">
        <h1>Conselho de LLMs</h1>
        <button className="new-conversation-btn" onClick={onNewConversation}>
          + Nova conversa
        </button>
      </div>

      <div className="conversation-list">
        {conversations.length === 0 ? (
          <div className="no-conversations">Ainda não há conversas</div>
        ) : (
          conversations.map((conv) => (
            <div
              key={conv.id}
              className={`conversation-item ${
                conv.id === currentConversationId ? 'active' : ''
              }`}
              onClick={() => onSelectConversation(conv.id)}
            >
              <div className="conversation-title">
                {conv.title || 'Nova conversa'}
              </div>
              <div className="conversation-meta">
                {conv.message_count} {conv.message_count === 1 ? 'mensagem' : 'mensagens'}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
