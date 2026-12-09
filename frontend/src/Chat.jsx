import { useState } from 'react'
import { MessageCircle, Send } from 'lucide-react'
import { request } from './api.js'
import { Button, Field, Notice, Panel } from './ui.jsx'

const prompts = ['How do I request a return?', 'What if my item arrived damaged?', 'When will I get my refund?']

export default function Chat({ messages, setMessages }) {
  const [product, setProduct] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function send(value) {
    const text = value.trim()
    if (!text || busy) return
    setMessage('')
    setError('')
    setBusy(true)
    try {
      const answer = await request('/ai/chat', { method: 'POST', data: { message: text, product: product.trim() || null } })
      setMessages((previous) => [...previous, { role: 'user', text }, { role: 'assistant', text: answer.answer || answer.reply, sources: answer.sources, mode: answer.mode }])
    } catch (exception) {
      setError(exception.message)
      setMessage(text)
    } finally {
      setBusy(false)
    }
  }

  return <Panel title="Ask a policy question"
    action={<Button variant="secondary" disabled={busy || !messages.length}
      onClick={() => { setMessages([]); setError(''); setMessage('') }}>Clear chat</Button>}>
    <div className="form">
      <Field label="Product or category" hint="Optional"><input value={product} onChange={(event) => setProduct(event.target.value)} placeholder="e.g. headphones" /></Field>
      {!messages.length && <div className="chat-empty"><MessageCircle size={28} />
        <div className="flex flex-wrap gap-2">{prompts.map((prompt) =>
          <Button key={prompt} variant="secondary" disabled={busy} onClick={() => send(prompt)}>{prompt}</Button>)}</div>
      </div>}
      <div className="chat-log" role="log" aria-live="polite">
        {messages.map((item, index) => <article key={index} className={'message ' + item.role}>
          <strong>{item.role === 'user' ? 'You' : 'Policy assistant'}</strong>
          <p>{item.text}</p>
          {item.mode && <small>{item.mode}</small>}
          {!!item.sources?.length && <details><summary>Policy sources</summary><ul>
            {item.sources.map((source, id) => <li key={id}>{source}</li>)}
          </ul></details>}
        </article>)}
      </div>
      {busy && <Notice>Searching the policy knowledge base?</Notice>}
      <Notice error>{error}</Notice>
      <form className="composer" onSubmit={(event) => { event.preventDefault(); send(message) }}>
        <input aria-label="Your policy question" value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Type your question?" required />
        <Button type="submit" busy={busy} disabled={!message.trim()}><Send size={16} />Send</Button>
      </form>
    </div>
  </Panel>
}
