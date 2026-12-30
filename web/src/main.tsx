// reload to pick up child document visibility
import { createRoot } from 'react-dom/client';
import App from './App';
import '@blocknote/mantine/style.css';
import './styles.css';

createRoot(document.getElementById('root')!).render(<App />);
