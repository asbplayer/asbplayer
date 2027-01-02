import project from '@project/common/project';
import { docsUrl } from '@project/common/util/project';
import { makeStyles } from '@mui/styles';
import type { Theme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import BugReportIcon from '@mui/icons-material/BugReport';
import CloseIcon from '@mui/icons-material/Close';
import TutorialIcon from '@project/common/ui/components/TutorialIcon';
import IconButton from '@mui/material/IconButton';
import HistoryIcon from '@mui/icons-material/History';
import SaveAltIcon from '@mui/icons-material/SaveAlt';
import TimelineIcon from '@mui/icons-material/Timeline';
import SettingsIcon from '@mui/icons-material/Settings';
import Toolbar from '@mui/material/Toolbar';
import type { TooltipProps } from '@mui/material/Tooltip';
import Tooltip from '@project/common/ui/components/Tooltip';
import Typography from '@mui/material/Typography';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import GitHubIcon from '@mui/icons-material/GitHub';
import ClickAwayListener from '@mui/material/ClickAwayListener';
import Grow from '@mui/material/Grow';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import type { LinkProps as MuiLinkProps } from '@mui/material/Link';
import MuiLink from '@mui/material/Link';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import ListItemIcon from '@mui/material/ListItemIcon';
import Paper from '@mui/material/Paper';
import Popover from '@mui/material/Popover';
import Popper from '@mui/material/Popper';
import ErrorIcon from '@mui/icons-material/Error';
import BarChartIcon from '@mui/icons-material/BarChart';
import PolicyIcon from '@mui/icons-material/Policy';
import { clipboardWrite } from '@project/common/util/clipboard';
import useConfirmation from '@project/common/ui/hooks/use-confirmation';
import { iosStatusBarClearanceTop } from '@project/common/ui/components/PanelDialog';

interface BarProps {
    drawerWidth: number;
    drawerOpen: boolean;
    hidden: boolean;
    title: string;
    canDownloadSubtitles: boolean;
    lastError?: any;
    lang: string;
    onClose?: () => void;
    onFileSelector?: () => void;
    onDownloadSubtitleFilesAsSrt: () => void;
    onDownloadSubtitleTimeline: () => void;
    onOpenSettings: () => void;
    onOpenCopyHistory: () => void;
    onCopyLastError: (error: string) => void;
    onOpenStatistics?: () => void;
}

interface StyleProps {
    drawerWidth: number;
}

const useStyles = makeStyles<Theme, StyleProps, string>((theme) => ({
    title: {
        flexGrow: 1,
    },
    appBar: {
        backgroundColor: '#ff1f62',
        backgroundImage: 'linear-gradient(150deg, #ff1f62, #49007a 160%)',
        paddingTop: iosStatusBarClearanceTop,
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
        transition: theme.transitions.create(['margin', 'width'], {
            easing: theme.transitions.easing.sharp,
            duration: theme.transitions.duration.leavingScreen,
        }),
    },
    appBarShift: {
        width: ({ drawerWidth }) => `calc(100% - ${drawerWidth}px)`,
        transition: theme.transitions.create(['margin', 'width'], {
            easing: theme.transitions.easing.easeOut,
            duration: theme.transitions.duration.enteringScreen,
        }),
        marginRight: ({ drawerWidth }) => drawerWidth,
    },
    drawerButton: {
        transform: 'scaleX(1)',
        width: 40,
        padding: 8,
        transition: theme.transitions.create(['transform', 'padding', 'width'], {
            easing: theme.transitions.easing.sharp,
            duration: theme.transitions.duration.leavingScreen,
        }),
    },
    drawerButtonShift: {
        transform: 'scaleX(0)',
        width: 0,
        padding: 0,
        transition: theme.transitions.create(['transform', 'padding', 'width'], {
            easing: theme.transitions.easing.easeOut,
            duration: theme.transitions.duration.enteringScreen,
        }),
    },
    hide: {
        display: 'none',
    },
    menu: {
        '& .MuiLink-root': {
            textDecoration: 'none',
        },
    },
    closeButtonConfirming: {
        backgroundColor: 'rgba(255, 255, 255, 0.2)',
        boxShadow: 'inset 0 0 0 1px rgba(255, 255, 255, 0.6)',
        '&:hover': {
            backgroundColor: 'rgba(255, 255, 255, 0.3)',
        },
    },
}));

interface CopyHistoryTooltipStylesProps {
    show: boolean;
}

interface CopyHistoryTooltipProps extends TooltipProps {
    show: boolean;
}

const useCopyHistoryTooltipStyles = makeStyles<Theme, CopyHistoryTooltipStylesProps, string>(() => ({
    tooltip: ({ show }) => ({
        display: show ? 'block' : 'none',
    }),
}));

function CopyHistoryTooltip({ show, ...toolTipProps }: CopyHistoryTooltipProps) {
    const classes = useCopyHistoryTooltipStyles({ show: show });
    return <Tooltip classes={classes} {...toolTipProps} />;
}

export interface MenuRegionRect {
    left: number;
    right: number;
    top: number;
    bottom: number;
}

export function isPointInMenuRegion(x: number, y: number, button: MenuRegionRect, menu: MenuRegionRect): boolean {
    const inRect = (r: MenuRegionRect) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    if (inRect(button) || inRect(menu)) return true;

    // Trapezoid from button's top edge down to menu's top edge (covers the gap and diagonal corner)
    if (y >= button.top && y <= menu.top && menu.top > button.top) {
        const t = (y - button.top) / (menu.top - button.top);
        const left = button.left + (Math.min(button.left, menu.left) - button.left) * t;
        const right = button.right + (Math.max(button.right, menu.right) - button.right) * t;
        return x >= left && x <= right;
    }

    return false;
}

const Link = ({ children, ...props }: MuiLinkProps) => {
    return (
        <MuiLink component="a" target="_blank" rel="noreferrer" color="inherit" {...props}>
            {children}
        </MuiLink>
    );
};
export default function Bar({
    drawerWidth,
    drawerOpen,
    hidden,
    title,
    canDownloadSubtitles,
    lastError,
    lang,
    onClose,
    onOpenSettings,
    onOpenCopyHistory,
    onDownloadSubtitleFilesAsSrt,
    onDownloadSubtitleTimeline,
    onCopyLastError,
    onOpenStatistics,
}: BarProps) {
    const classes = useStyles({ drawerWidth });
    const { t } = useTranslation();

    const [closeTooltipHovered, setCloseTooltipHovered] = useState<boolean>(false);
    const {
        confirming: confirmingClose,
        confirm: handleCloseClick,
        reset: resetCloseConfirmation,
    } = useConfirmation(() => {
        setCloseTooltipHovered(false);
        onClose?.();
    });
    useEffect(() => {
        if (!onClose || hidden) {
            resetCloseConfirmation();
            setCloseTooltipHovered(false);
        }
    }, [onClose, hidden, resetCloseConfirmation]);

    const [downloadMenuAnchorEl, setDownloadMenuAnchorEl] = useState<HTMLElement>();
    const [downloadMenuOpen, setDownloadMenuOpen] = useState<boolean>(false);
    const handleDownloadMenuOpen = useCallback((e: React.UIEvent) => {
        setDownloadMenuAnchorEl(e.currentTarget as HTMLElement);
        setDownloadMenuOpen(true);
    }, []);
    const handleDownloadMenuClose = useCallback(() => {
        setDownloadMenuOpen(false);
    }, []);
    useEffect(() => {
        if (!canDownloadSubtitles) handleDownloadMenuClose();
    }, [canDownloadSubtitles, handleDownloadMenuClose]);
    const handleDownloadSrt = useCallback(() => {
        handleDownloadMenuClose();
        onDownloadSubtitleFilesAsSrt();
    }, [handleDownloadMenuClose, onDownloadSubtitleFilesAsSrt]);
    const handleDownloadTimeline = useCallback(() => {
        handleDownloadMenuClose();
        onDownloadSubtitleTimeline();
    }, [handleDownloadMenuClose, onDownloadSubtitleTimeline]);

    const [menuAnchorEl, setMenuAnchorEl] = useState<HTMLElement>();
    const [menuOpen, setMenuOpen] = useState<boolean>(false);
    const menuRef = useRef<HTMLDivElement | null>(null);
    const handleMenuClose = useCallback(() => {
        setMenuOpen(false);
    }, []);
    const handleMenuOpen = useCallback((e: React.UIEvent) => {
        setMenuAnchorEl(e.currentTarget as HTMLElement);
        setMenuOpen(true);
    }, []);
    const handleMenuClickAway = useCallback(
        (event: MouseEvent | TouchEvent) => {
            if (menuAnchorEl && event.target instanceof Node && menuAnchorEl.contains(event.target)) {
                return;
            }
            setMenuOpen(false);
        },
        [menuAnchorEl]
    );
    useEffect(() => {
        if (hidden) setMenuOpen(false);
    }, [hidden]);
    useEffect(() => {
        if (!menuOpen || !menuAnchorEl) return;

        const handleMouseMove = (event: MouseEvent) => {
            const menuEl = menuRef.current;
            if (!menuEl) return;
            const buttonRect = menuAnchorEl.getBoundingClientRect();
            const menuRect = menuEl.getBoundingClientRect();
            if (menuRect.width === 0 && menuRect.height === 0) return;
            if (!isPointInMenuRegion(event.clientX, event.clientY, buttonRect, menuRect)) {
                setMenuOpen(false);
            }
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setMenuOpen(false);
        };

        window.addEventListener('mousemove', handleMouseMove);
        document.documentElement.addEventListener('mouseleave', handleMenuClose);
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            document.documentElement.removeEventListener('mouseleave', handleMenuClose);
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [menuOpen, menuAnchorEl, handleMenuClose]);
    const handleCopyLastError = useCallback(async () => {
        if (!lastError) {
            return;
        }

        let errorString: string;

        if (lastError instanceof Error) {
            errorString = `${lastError.message}\n${lastError.stack}`;
        } else {
            errorString = String(lastError);
        }

        await clipboardWrite(errorString);
        onCopyLastError(errorString);
    }, [lastError, onCopyLastError]);

    return (
        <>
            <AppBar
                position="sticky"
                className={[classes.appBar, drawerOpen && classes.appBarShift, hidden && classes.hide]
                    .filter(Boolean)
                    .join(' ')}
            >
                <Toolbar>
                    {onClose && (
                        <Tooltip
                            title={t(confirmingClose ? 'bar.confirmClose' : 'action.close')}
                            open={confirmingClose || closeTooltipHovered}
                            onOpen={() => setCloseTooltipHovered(true)}
                            onClose={() => setCloseTooltipHovered(false)}
                            arrow
                            placement="bottom-start"
                            disableFocusListener
                            disableTouchListener
                        >
                            <IconButton
                                edge="start"
                                color="inherit"
                                sx={{
                                    marginRight: canDownloadSubtitles ? '-12px' : 1,
                                }}
                                className={confirmingClose ? classes.closeButtonConfirming : undefined}
                                aria-label={t(confirmingClose ? 'bar.confirmClose' : 'action.close')}
                                onClick={handleCloseClick}
                            >
                                <CloseIcon />
                            </IconButton>
                        </Tooltip>
                    )}
                    {canDownloadSubtitles && (
                        <Tooltip title={t('action.downloadSubtitlesAsSrt')}>
                            <IconButton
                                edge={onClose ? false : 'start'}
                                color="inherit"
                                sx={{ marginRight: 1 }}
                                onClick={handleDownloadMenuOpen}
                            >
                                <SaveAltIcon />
                            </IconButton>
                        </Tooltip>
                    )}
                    <Typography variant="h6" noWrap className={classes.title}>
                        {title}
                    </Typography>
                    <IconButton edge="end" color="inherit" onClick={handleMenuOpen} onMouseEnter={handleMenuOpen}>
                        <GitHubIcon />
                    </IconButton>
                    <Tooltip title={t('bar.settings')}>
                        <IconButton edge="end" color="inherit" onClick={onOpenSettings}>
                            <SettingsIcon />
                        </IconButton>
                    </Tooltip>
                    <Box sx={{ display: 'flex', alignItems: 'center' }}>
                        <CopyHistoryTooltip title={t('bar.miningHistory')} show={!drawerOpen}>
                            <IconButton
                                edge="end"
                                color="inherit"
                                className={`${classes.drawerButton}${drawerOpen ? ` ${classes.drawerButtonShift}` : ''}`}
                                onClick={onOpenCopyHistory}
                            >
                                <HistoryIcon />
                            </IconButton>
                        </CopyHistoryTooltip>
                        {onOpenStatistics && (
                            <Tooltip title={t('statistics.title')}>
                                <IconButton
                                    edge="end"
                                    color="inherit"
                                    onClick={onOpenStatistics}
                                    className={`${classes.drawerButton}${drawerOpen ? ` ${classes.drawerButtonShift}` : ''}`}
                                >
                                    <BarChartIcon />
                                </IconButton>
                            </Tooltip>
                        )}
                    </Box>
                </Toolbar>
            </AppBar>
            <Popover
                open={downloadMenuOpen && canDownloadSubtitles}
                anchorEl={downloadMenuAnchorEl}
                onClose={handleDownloadMenuClose}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
                transformOrigin={{ vertical: 'top', horizontal: 'left' }}
            >
                <List dense onMouseLeave={handleDownloadMenuClose}>
                    <ListItem disablePadding>
                        <ListItemButton onClick={handleDownloadSrt}>
                            <ListItemIcon>
                                <SaveAltIcon />
                            </ListItemIcon>
                            <ListItemText primary={t('action.downloadSubtitlesAsSrt')} />
                        </ListItemButton>
                    </ListItem>
                    <ListItem disablePadding>
                        <ListItemButton onClick={handleDownloadTimeline}>
                            <ListItemIcon>
                                <TimelineIcon />
                            </ListItemIcon>
                            <ListItemText primary={t('action.downloadSubtitleTimelineAsHtml')} />
                        </ListItemButton>
                    </ListItem>
                </List>
            </Popover>
            <Popper
                open={menuOpen}
                anchorEl={menuAnchorEl}
                placement="bottom-end"
                transition
                sx={{ zIndex: (theme) => theme.zIndex.modal }}
            >
                {({ TransitionProps }) => (
                    <Grow {...TransitionProps} style={{ transformOrigin: 'top right' }}>
                        <Paper ref={menuRef} elevation={8}>
                            <ClickAwayListener onClickAway={handleMenuClickAway}>
                                <List className={classes.menu} dense>
                                    <Link href={docsUrl(lang, 'docs/intro')}>
                                        <ListItem disablePadding>
                                            <ListItemButton>
                                                <ListItemIcon>
                                                    <TutorialIcon />
                                                </ListItemIcon>
                                                <ListItemText primary={t('action.userGuide')} />
                                            </ListItemButton>
                                        </ListItem>
                                    </Link>
                                    <Link href={`${project.urls.repo}/issues`}>
                                        <ListItem disablePadding>
                                            <ListItemButton>
                                                <ListItemIcon>
                                                    <BugReportIcon />
                                                </ListItemIcon>
                                                <ListItemText primary={t('bar.submitIssue')} />
                                            </ListItemButton>
                                        </ListItem>
                                    </Link>
                                    {project.urls.privacy && (
                                        <Link href={project.urls.privacy}>
                                            <ListItem disablePadding>
                                                <ListItemButton>
                                                    <ListItemIcon>
                                                        <PolicyIcon />
                                                    </ListItemIcon>
                                                    <ListItemText primary={t('about.privacyPolicy')} />
                                                </ListItemButton>
                                            </ListItem>
                                        </Link>
                                    )}
                                    {lastError && (
                                        <ListItem disablePadding>
                                            <ListItemButton onClick={handleCopyLastError}>
                                                <ListItemIcon>
                                                    <ErrorIcon />
                                                </ListItemIcon>
                                                <ListItemText primary={t('bar.copyLastError')} />
                                            </ListItemButton>
                                        </ListItem>
                                    )}
                                </List>
                            </ClickAwayListener>
                        </Paper>
                    </Grow>
                )}
            </Popper>
        </>
    );
}
