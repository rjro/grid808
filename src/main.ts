import './styles/main.css';
import { DrumMachineApp } from './ui/app';

const root = document.getElementById('app');
if (root) {
  new DrumMachineApp(root);
}
