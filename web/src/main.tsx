import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import '@blocknote/mantine/style.css';
import './styles.css';

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: unknown) { console.error('[craft-web] render error', error, info); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className='error-screen' role='alert'>
        <div className='error-card'>
          <h1>页面渲染出错了</h1>
          <p>{this.state.error.message || '未知错误'}</p>
          <p className='error-hint'>文档数据仍保存在服务器上，可以重试、刷新，或返回文档列表。</p>
          <div className='error-actions'>
            <button className='new-btn inline' onClick={() => this.setState({ error: null })}>重试</button>
            <button className='ghost-btn bordered' onClick={() => window.location.reload()}>刷新页面</button>
            <button className='ghost-btn bordered' onClick={() => { window.location.href = '/'; }}>返回文档列表</button>
          </div>
        </div>
      </div>
    );
  }
}

/* Disable page zoom everywhere: Ctrl/Cmd + wheel, macOS pinch gestures, keyboard shortcuts and touch pinches. */
{ 
  window.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) e.preventDefault(); }, { passive: false });
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '_', '0'].includes(e.key)) e.preventDefault();
  }, { capture: true });
  const blockGesture = (e: Event) => e.preventDefault();
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, blockGesture, { passive: false });
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
}

createRoot(document.getElementById('root')!).render(<ErrorBoundary><App /></ErrorBoundary>);
