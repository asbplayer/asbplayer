import React from 'react';
import { makeStyles } from '@mui/styles';
import Fade from '@mui/material/Fade';
import type { Theme } from '@mui/material/styles';

interface StylesProps {
    dragging: boolean;
    logoUrl: string;
}

interface Props {
    dragging: boolean;
    loading: boolean;
    logoUrl: string;
}

const useStyles = makeStyles<Theme, StylesProps>(() => ({
    root: ({ dragging }) => ({
        position: 'absolute',
        inset: 0,
        zIndex: 101,
        pointerEvents: dragging ? 'auto' : 'none',
    }),
    transparentBackground: ({ logoUrl }) => ({
        '&::before': {
            content: "' '",
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'center',
            textAlign: 'center',
            backgroundSize: '300px 300px',
            backgroundRepeat: 'no-repeat',
            backgroundPosition: 'center',
            backgroundImage: `url(${logoUrl})`,
            backgroundBlendMode: 'overlay',
            background: 'rgba(0, 0, 0, .3)',
            filter: 'drop-shadow(10px 10px 10px rgb(0, 0, 0, .4))',
        },
        width: '100%',
        height: '100%',
    }),
}));

export default function DragOverlay({ dragging, loading, logoUrl }: Props) {
    const classes = useStyles({ dragging, logoUrl });

    return (
        <div className={classes.root}>
            <Fade in={dragging || loading}>
                <div className={classes.transparentBackground} />
            </Fade>
        </div>
    );
}
