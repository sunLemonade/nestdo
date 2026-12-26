import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { TodoCore } from './core/todoCore';
import { createStorage, systemClock } from './platform/runtime';
import './styles.css';

async function bootstrap() {
  const core = await TodoCore.load({ clock: systemClock, storage: createStorage() });
  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <App core={core} />
    </StrictMode>,
  );
}

bootstrap().catch((error: unknown) => {
  console.error('Failed to start Nestdo', error);
  const root = document.getElementById('root');
  if (root) {
    const isZh = navigator.language.toLowerCase().startsWith('zh');
    root.textContent = isZh ? '启动失败，请重新打开应用。' : 'Failed to start. Please reopen the app.';
  }
});
