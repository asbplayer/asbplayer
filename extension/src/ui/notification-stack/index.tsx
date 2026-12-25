import { createRoot } from 'react-dom/client';
import NotificationStackUiRoot from '@/ui/components/NotificationStackUiRoot';

export function renderNotificationStackUi(element: Element) {
    createRoot(element).render(<NotificationStackUiRoot />);
}
