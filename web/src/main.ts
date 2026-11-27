import '@fontsource/alfa-slab-one/400.css';
import '@fontsource/atkinson-hyperlegible-next/400.css';
import '@fontsource/atkinson-hyperlegible-next/700.css';
import { ensureBuffer } from './chain/provider';
import { mountShell } from './ui/shell';

ensureBuffer();

const root = document.getElementById('app');
if (!root) throw new Error('missing #app');
mountShell(root);
