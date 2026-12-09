import { useEffect, useState } from 'react'
import {
  Activity, ArrowDownToLine, ArrowDownRight, BarChart3, ClipboardList, FileText,
  FlaskConical, Headphones, Layers3, Menu, RotateCcw, Settings2, Sparkles, X,
} from 'lucide-react'
import { request } from './api.js'
import { ModelPicker, Batch, Records, Studio, Triage } from './Operations.jsx'
import { Analytics, ModelLab, Policies } from './Admin.jsx'
import Chat from './Chat.jsx'

const workspaces = [
  { id: 'operations', label: 'Operations', icon: Layers3, pages: [
    { id: 'triage', label: 'Live triage', icon: Activity, view: Triage, model: true,
      title: 'Live return triage', description: 'Classify a customer complaint and decide where to route the return.' },
    { id: 'batch', label: 'Batch upload', icon: ArrowDownToLine, view: Batch, model: true,
      title: 'Batch upload', description: 'Classify a CSV of return complaints in one run.' },
    { id: 'records', label: 'Return records', icon: ClipboardList, view: Records,
      title: 'Return records', description: 'Review previous classifications and export the operational history.' },
    { id: 'studio', label: 'AI Studio', icon: Sparkles, view: Studio,
      title: 'AI Studio', description: 'Analyze complaint language, draft a customer reply, and translate text.' },
  ] },
  { id: 'customer', label: 'Customer', icon: Headphones, pages: [
    { id: 'assistant', label: 'Policy assistant', icon: Headphones, view: Chat,
      title: 'Return policy assistant', description: 'Ask about returns, refunds, damaged items, and cancellations.' },
  ] },
  { id: 'admin', label: 'Admin', icon: Settings2, pages: [
    { id: 'policies', label: 'Policy management', icon: FileText, view: Policies,
      title: 'Policy knowledge base', description: 'Manage the documents the customer assistant uses to answer questions.' },
    { id: 'models', label: 'Model Lab', icon: FlaskConical, view: ModelLab,
      title: 'Model Lab', description: 'Compare the saved evaluation results for both return classifiers.' },
    { id: 'analytics', label: 'Analytics', icon: BarChart3, view: Analytics,
      title: 'Returns analytics', description: 'Track return reasons, classification confidence, and historical trends.' },
    { id: 'records', label: 'Return records', icon: ClipboardList, view: Records,
      title: 'Return records', description: 'Review, export, or clear the classification history.' },
  ] },
]

function readRoute() {
  const [id, pageId] = window.location.hash.slice(1).split('/')
  const workspace = workspaces.find((item) => item.id === id) || workspaces[0]
  return { workspace, page: workspace.pages.find((item) => item.id === pageId) || workspace.pages[0] }
}

export default function App() {
  const [{ workspace, page }, setRoute] = useState(readRoute)
  const [chatMessages, setChatMessages] = useState([])
  const [model, setModel] = useState('tfidf_logreg')
  const [status, setStatus] = useState('Connecting')
  const [drawerOpen, setDrawerOpen] = useState(false)

  useEffect(() => {
    const updateRoute = () => { setRoute(readRoute()); setDrawerOpen(false) }
    const handleEscape = (event) => { if (event.key === 'Escape') setDrawerOpen(false) }
    window.addEventListener('hashchange', updateRoute)
    window.addEventListener('keydown', handleEscape)
    return () => {
      window.removeEventListener('hashchange', updateRoute)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    const check = () => request('/health', { signal: controller.signal }).then(
      () => setStatus('API connected'),
      () => { if (!controller.signal.aborted) setStatus('API unavailable') },
    )
    check()
    const timer = setInterval(check, 15000)
    return () => { clearInterval(timer); controller.abort() }
  }, [])
  useEffect(() => { document.title = page.title + ' | ReturnSense AI' }, [page.title])

  const Page = page.view
  const PageIcon = page.icon
  const workspaceHash = '#' + workspace.id + '/'
  return <div className="shell">
    <a className="skip-link" href="#main-content" onClick={(event) => {
      event.preventDefault()
      document.getElementById('main-content')?.focus()
    }}>Skip to content</a>
    {drawerOpen && <button className="scrim" type="button" aria-label="Close navigation" onClick={() => setDrawerOpen(false)} />}
    <aside id="navigation" className={'rail ' + (drawerOpen ? 'rail-open' : '')}>
      <div className="brand"><span className="brand-mark"><RotateCcw size={23} /></span><div><strong>ReturnSense</strong><span>AI workspace</span></div>
        <button type="button" className="mobile-close icon-button" aria-label="Close navigation" onClick={() => setDrawerOpen(false)}><X size={21} /></button>
      </div>
      <nav aria-label="Workspaces">
        <p className="rail-label">Workspaces</p>
        {workspaces.map(({ id, label, icon: Icon, pages }) =>
          <a key={id} href={'#' + id + '/' + pages[0].id} aria-current={workspace.id === id ? 'true' : undefined}
            onClick={() => setDrawerOpen(false)}><Icon size={18} />{label}</a>)}
      </nav>
      <nav className="tool-list" aria-label={workspace.label + ' tools'}>
        <p className="rail-label">{workspace.label} tools</p>
        {workspace.pages.map(({ id, label, icon: Icon }) =>
          <a key={id} href={workspaceHash + id} aria-current={page.id === id ? 'page' : undefined}
            onClick={() => setDrawerOpen(false)}><Icon size={17} />{label}{page.id === id && <ArrowDownRight className="ml-auto" size={15} />}</a>)}
      </nav>
      <div className="rail-footer"><span className={status === 'API connected' ? 'dot online' : 'dot'} />{status}</div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <button type="button" className="mobile-menu icon-button" aria-expanded={drawerOpen} aria-controls="navigation"
          aria-label="Open navigation" onClick={() => setDrawerOpen(true)}><Menu size={22} /></button>
        <div className="breadcrumb"><span>{workspace.label}</span><span aria-hidden="true">/</span><strong>{page.label}</strong></div>
        {page.model && <ModelPicker value={model} onChange={setModel} />}
      </header>
      <main id="main-content" className="content" tabIndex={-1}>
        <header className="hero">
          <div className="hero-mark"><PageIcon size={26} strokeWidth={1.6} /></div>
          <h1>{page.title}</h1>
          <p>{page.description}</p>
        </header>
        <Page key={workspace.id + '/' + page.id} model={model} admin={workspace.id === 'admin'}
          messages={chatMessages} setMessages={setChatMessages} />
      </main>
    </div>
  </div>
}
