import type { ReactNode } from 'react';
import styles from './BrowserPopup.module.css';

interface Props {
    src: string;
    alt: string;
}

// The extension toolbar's marks: the extensions puzzle and the asbplayer logo
// (common/ui/components/LogoIcon.tsx).
const PuzzleIcon = () => (
    <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M10.5 4.5c.28 0 .5.22.5.5v2h6v6h2c.28 0 .5.22.5.5s-.22.5-.5.5h-2v6h-2.12c-.68-1.75-2.39-3-4.38-3s-3.7 1.25-4.38 3H4v-2.12c1.75-.68 3-2.39 3-4.38S5.76 9.8 4.01 9.12L4 7h6V5c0-.28.22-.5.5-.5m0-2C9.12 2.5 8 3.62 8 5H4c-1.1 0-1.99.9-1.99 2v3.8h.29c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-.3c0-1.49 1.21-2.7 2.7-2.7s2.7 1.21 2.7 2.7v.3H17c1.1 0 2-.9 2-2v-4c1.38 0 2.5-1.12 2.5-2.5S20.38 11 19 11V7c0-1.1-.9-2-2-2h-4c0-1.38-1.12-2.5-2.5-2.5" />
    </svg>
);

const AsbplayerIcon = () => (
    <svg className={styles.logo} viewBox="0 0 28 28" aria-hidden="true">
        <path
            fill="white"
            d="M 0 0 L 0 20 L 4 21 A 1 1 0 0 0 8 21 L 8 6 A 1 1 0 0 0 4 6 L 4 21 L 0 20 L 0 0 L 12 0 L 12 23 L 22 23 A 1 1 0 0 0 22 19 L 16 19 L 16 6 A 1 1 0 0 0 12 6 L 12 0 L 20 0 L 20 13 A 1 1 0 0 0 24 13 L 24 6 A 1 1 0 0 0 20 6 L 20 0"
        />
    </svg>
);

/**
 * The top of the extension popup under a drawn browser toolbar; only the popup is a
 * screenshot. Its right corner sits under the selected action, and its left edge is a
 * mid-popup crop.
 */
const BrowserPopup = ({ src, alt }: Props): ReactNode => {
    return (
        <div className={styles.window}>
            <div className={styles.toolbar} aria-hidden="true">
                <span className={`${styles.action} ${styles.selected}`}>
                    <AsbplayerIcon />
                </span>
                <span className={styles.action}>
                    <PuzzleIcon />
                </span>
            </div>
            <img className={styles.popup} src={src} alt={alt} />
        </div>
    );
};

export default BrowserPopup;
