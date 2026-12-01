import { useId } from 'react';
import type { ReactNode } from 'react';

interface Spotlight {
    /** Screenshot dimensions and circle center/radius, all in image pixels. */
    width: number;
    height: number;
    x: number;
    y: number;
    radius: number;
}

interface Props {
    src: string;
    alt: string;
    width: number;
    spotlight: Spotlight;
}

const DIM = 0.4;

/**
 * A screenshot dimmed toward the point of interest with a radial gradient. Image coordinates
 * keep the gradient aligned at any display width.
 */
const SpotlightScreenshot = ({ src, alt, width, spotlight }: Props): ReactNode => {
    // useId can contain characters that are not valid in a url(#...) reference.
    const id = `spotlight-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

    return (
        <div
            style={{
                position: 'relative',
                width,
                maxWidth: '100%',
                margin: '0 auto',
                overflow: 'hidden',
                borderRadius: 8,
                boxShadow: '0 2px 14px rgba(0, 0, 0, 0.25)',
            }}
        >
            <img src={src} alt={alt} style={{ display: 'block', width: '100%' }} />
            <svg
                aria-hidden="true"
                viewBox={`0 0 ${spotlight.width} ${spotlight.height}`}
                preserveAspectRatio="none"
                style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    pointerEvents: 'none',
                }}
            >
                <defs>
                    <radialGradient
                        id={id}
                        gradientUnits="userSpaceOnUse"
                        cx={spotlight.x}
                        cy={spotlight.y}
                        r={spotlight.radius}
                    >
                        <stop offset="0" stopColor="black" stopOpacity="0" />
                        <stop offset="1" stopColor="black" stopOpacity={DIM} />
                    </radialGradient>
                </defs>
                <rect width={spotlight.width} height={spotlight.height} fill={`url(#${id})`} />
            </svg>
        </div>
    );
};

export default SpotlightScreenshot;
