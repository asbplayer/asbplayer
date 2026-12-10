import React from 'react';
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import CardMedia from '@mui/material/CardMedia';
import { isMobile } from 'react-device-detect';
import type { MediaFragment } from '@project/common';
import { useWindowSize } from '@project/common/ui/hooks/use-window-size';
import { useImageData } from '@project/common/ui/hooks/use-image-data';
import Slider from '@mui/material/Slider';
import Modal from '@mui/material/Modal';
import { humanReadableTime } from '@project/common/util';
import Tooltip from '@project/common/ui/components/Tooltip';

const previewPadding = {
    paddingTop: 'max(16px, env(safe-area-inset-top))',
    paddingBottom: 'max(16px, env(safe-area-inset-bottom))',
    paddingLeft: 'max(16px, env(safe-area-inset-left))',
    paddingRight: 'max(16px, env(safe-area-inset-right))',
};
const mobileSliderSpacePx = 64;

interface Props {
    open: boolean;
    image?: MediaFragment;
    interval?: number[];
    timestampInterval?: number[];
    onClose: () => void;
    onTimestampChange: (timestamp: number) => void;
    onTimestampIntervalChange?: (timestampInterval: number[]) => void;
}

interface ValueLabelComponentProps {
    children: React.ReactElement;
    open: boolean;
    value: number;
}

const ValueLabelComponent = ({ children, open, value }: ValueLabelComponentProps) => {
    return (
        <Tooltip open={open} enterTouchDelay={0} placement="bottom" title={value}>
            {children}
        </Tooltip>
    );
};

export default function ImageDialog({
    open,
    image,
    interval,
    timestampInterval,
    onClose,
    onTimestampChange,
    onTimestampIntervalChange,
}: Props) {
    const { width, height, dataUrl } = useImageData({ image, smoothTransition: true });
    const [windowWidth, windowHeight] = useWindowSize(open && !isMobile);

    if (!image || !dataUrl || !open || width <= 0 || height <= 0) {
        return null;
    }

    const webm = image.extension === 'webm';
    const showTimestampSlider = interval !== undefined && image.canChangeTimestamp && !image.animated;
    const showIntervalSlider =
        webm && interval !== undefined && timestampInterval !== undefined && onTimestampIntervalChange !== undefined;
    const sliderSpace = (Number(showTimestampSlider) + Number(showIntervalSlider)) * mobileSliderSpacePx;
    const aspectRatio = width / height;
    const availableMobileHeight = `100dvh - ${previewPadding.paddingTop} - ${previewPadding.paddingBottom} - ${sliderSpace}px`;
    const previewWidth = isMobile
        ? `min(${width}px, 100%, calc((${availableMobileHeight}) * ${aspectRatio}))`
        : Math.min(width, windowWidth / 2, (windowHeight / 2) * aspectRatio);
    const mediaStyle = { display: 'block', width: '100%', aspectRatio, backgroundSize: 'contain' };

    return (
        <div>
            <Modal
                disableRestoreFocus
                sx={{ display: 'grid', placeItems: 'center', ...(isMobile ? previewPadding : undefined) }}
                open={open}
                onClose={onClose}
            >
                <Box sx={{ width: previewWidth, ...(isMobile && { '& .MuiSlider-root': { mt: 2 } }) }}>
                    <Card>
                        {webm ? (
                            <video
                                style={mediaStyle}
                                src={dataUrl}
                                title={image.name}
                                controls
                                autoPlay
                                loop
                                muted
                                playsInline
                            />
                        ) : (
                            <CardMedia image={dataUrl} title={image.name} style={mediaStyle} />
                        )}
                    </Card>
                    {showTimestampSlider && (
                        <Slider
                            slots={{ valueLabel: ValueLabelComponent }}
                            color="primary"
                            value={image.timestamp}
                            min={interval[0]}
                            max={interval[1]}
                            onChange={(_: unknown, newValue: number | number[]) =>
                                onTimestampChange(newValue as number)
                            }
                            valueLabelFormat={(v) => humanReadableTime(v, true)}
                            valueLabelDisplay="on"
                            track={false}
                        />
                    )}
                    {showIntervalSlider && (
                        <Slider
                            slots={{ valueLabel: ValueLabelComponent }}
                            color="primary"
                            value={timestampInterval}
                            min={interval[0]}
                            max={interval[1]}
                            onChange={(_: unknown, newValue: number | number[]) =>
                                onTimestampIntervalChange(newValue as number[])
                            }
                            valueLabelFormat={(v) => humanReadableTime(v, true)}
                            valueLabelDisplay="on"
                        />
                    )}
                </Box>
            </Modal>
        </div>
    );
}
