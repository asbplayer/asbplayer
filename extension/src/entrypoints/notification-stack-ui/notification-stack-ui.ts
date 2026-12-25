import { renderNotificationStackUi } from '@/ui/notification-stack';
import { configureExtensionLogProvider } from '@/services/extension-log-provider';

configureExtensionLogProvider();

window.addEventListener('load', () => {
    const root = document.getElementById('root');
    if (root) {
        renderNotificationStackUi(root);
    }
});
