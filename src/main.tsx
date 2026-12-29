import { createRoot } from 'react-dom/client';
import '@fontsource-variable/open-sans/index.css';
import './ui/styles.css';
import { Root } from './ui/App';
import { watchInstall, watchUpdates } from './ui/install';

watchInstall();
if (import.meta.env.PROD) watchUpdates().catch(() => {});

createRoot(document.getElementById('root')!).render(<Root />);
