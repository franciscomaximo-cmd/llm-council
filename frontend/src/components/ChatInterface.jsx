import { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import Stage1 from './Stage1';
import Stage2 from './Stage2';
import Stage3 from './Stage3';
import './ChatInterface.css';

export default function ChatInterface({
  conversation,
  onSendMessage,
  isLoading,
  pendingStatus,
}) {
  const [input, setInput] = useState('');
  const messagesEndRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [conversation]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (input.trim() && !isLoading) {
      onSendMessage(input);
      setInput('');
    }
  };

  const handleKeyDown = (e) => {
    // Submit on Enter (without Shift)
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  if (!conversation) {
    return (
      <div className="chat-interface">
        <div className="empty-state">
          <h2>Conselho de LLMs</h2>
          <p>Cria uma nova conversa para começar</p>
        </div>
      </div>
    );
  }

  return (
    <div className="chat-interface">
      <div className="messages-container">
        {conversation.messages.length === 0 ? (
          <div className="empty-state">
            <h2>Que decisão tens em mãos?</h2>
            <p>Descreve uma decisão pessoal ou de um projeto. O Contrarian, o Expansionist e o Executor analisam-na e o Chairman dá o veredicto.</p>
          </div>
        ) : (
          conversation.messages.map((msg, index) => (
            <div key={index} className="message-group">
              {msg.role === 'user' ? (
                <div className="user-message">
                  <div className="message-label">Tu</div>
                  <div className="message-content">
                    <div className="markdown-content">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="assistant-message">
                  <div className="message-label">Conselho</div>

                  {/* Stage 1 */}
                  {msg.loading?.stage1 && (
                    <div className="stage-loading">
                      <div className="spinner"></div>
                      <span>Fase 1: os conselheiros estão a analisar a decisão...</span>
                    </div>
                  )}
                  {msg.stage1 && <Stage1 responses={msg.stage1} />}

                  {/* Stage 2 */}
                  {msg.loading?.stage2 && (
                    <div className="stage-loading">
                      <div className="spinner"></div>
                      <span>Fase 2: revisão cruzada das respostas...</span>
                    </div>
                  )}
                  {msg.stage2 && (
                    <Stage2
                      rankings={msg.stage2}
                      labelToModel={msg.metadata?.label_to_model}
                      aggregateRankings={msg.metadata?.aggregate_rankings}
                    />
                  )}
                  {msg.stage3?.council_incomplete && (
                    <div className="council-incomplete" role="status">
                      <strong>Conselho incompleto:</strong>{' '}
                      {msg.stage1?.length
                        ? `só respondeu ${msg.stage1.length} conselheiro, por isso não houve revisão cruzada nem veredicto do Chairman.`
                        : 'nenhum conselheiro respondeu.'}{' '}
                      Os modelos gratuitos estão sobrecarregados; tenta de novo dentro de alguns minutos.
                    </div>
                  )}

                  {/* Stage 3 */}
                  {msg.loading?.stage3 && (
                    <div className="stage-loading">
                      <div className="spinner"></div>
                      <span>Fase 3: o Chairman está a preparar o veredicto...</span>
                    </div>
                  )}
                  {msg.stage3 && <Stage3 finalResponse={msg.stage3} />}
                </div>
              )}
            </div>
          ))
        )}

        {pendingStatus === 'waiting' && (
          <div className="loading-indicator" role="status">
            <div className="spinner"></div>
            <span>O conselho ainda está a trabalhar nesta pergunta… A resposta aparece aqui quando estiver pronta.</span>
          </div>
        )}
        {pendingStatus === 'failed' && (
          <div className="council-incomplete" role="status">
            A resposta não chegou. Cria uma nova conversa para tentar de novo.
          </div>
        )}

        {isLoading && (
          <div className="loading-indicator">
            <div className="spinner"></div>
            <span>A consultar o conselho...</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {conversation.messages.length === 0 && (
        <form className="input-form" onSubmit={handleSubmit}>
          <textarea
            className="message-input"
            placeholder="Descreve a decisão que tens de tomar e dá contexto: o que já existe, as restrições (tempo, dinheiro, pessoas), o que já está decidido, as opções em cima da mesa e o prazo. (Enter para enviar, Shift+Enter para mudar de linha)"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isLoading}
            rows={3}
          />
          <button
            type="submit"
            className="send-button"
            disabled={!input.trim() || isLoading}
          >
            Enviar
          </button>
        </form>
      )}
    </div>
  );
}
