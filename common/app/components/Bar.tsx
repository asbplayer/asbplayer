import project from '@project/common/project';
import { docsUrl } from '@project/common/util/project';
import { makeStyles } from '@mui/styles';
import type { Theme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import BugReportIcon from '@mui/icons-material/BugReport';
import CloseIcon from '@mui/icons-material/Close';
import TutorialIcon from '@project/common/components/TutorialIcon';
import IconButton from '@mui/material/IconButton';
import HistoryIcon from '@mui/icons-material/History';
import SaveAltIcon from '@mui/icons-material/SaveAlt';
import TimelineIcon from '@mui/icons-material/Timeline';
import SettingsIcon from '@mui/icons-material/Settings';
import Toolbar from '@mui/material/Toolbar';
import type { TooltipProps } from '@mui/material/Tooltip';
import Tooltip from '@project/common/components/Tooltip';
import Typography from '@mui/material/Typography';
import React, { useCallback, useEffect, useState } from 'react';
import GitHubIcon from '@mui/icons-material/GitHub';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import type { LinkProps as MuiLinkProps } from '@mui/material/Link';
import MuiLink from '@mui/material/Link';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import ListItemIcon from '@mui/material/ListItemIcon';
import Popover from '@mui/material/Popover';
import ErrorIcon from '@mui/icons-material/Error';
import BarChartIcon from '@mui/icons-material/BarChart';
import { clipboardWrite } from '@project/common/util/clipboard';
import useConfirmation from '@project/common/hooks/use-confirmation';
import { iosStatusBarClearanceTop } from '@project/common/components/PanelDialog';

interface BarProps {
    drawerWidth: number;
    drawerOpen: boolean;
    hidden: boolean;
    title: string;
    canDownloadSubtitles: boolean;
    lastError?: any;
    lang: string;
    onClose?: () => void;
    confirmClose: boolean;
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
    leftButton: {
        marginRight: theme.spacing(1),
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
    confirmClose,
    onOpenSettings,
    onOpenCopyHistory,
    onDownloadSubtitleFilesAsSrt,
    onDownloadSubtitleTimeline,
    onCopyLastError,
    onOpenStatistics,
}: BarProps) {
    const classes = useStyles({ drawerWidth });
    const { t } = useTranslation();

    const {
        confirming: confirmingClose,
        confirm: confirmCloseClick,
        reset: resetCloseConfirmation,
    } = useConfirmation(() => onClose?.());
    useEffect(() => {
        if (!confirmClose || !onClose || hidden) resetCloseConfirmation();
    }, [confirmClose, onClose, hidden, resetCloseConfirmation]);
    const handleCloseClick = confirmClose ? confirmCloseClick : onClose;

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
    const handleMenuClose = useCallback(() => {
        setMenuOpen(false);
    }, []);
    const handleMenuOpen = useCallback((e: React.UIEvent) => {
        setMenuAnchorEl(e.currentTarget as HTMLElement);
        setMenuOpen(true);
    }, []);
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
                            title={t(confirmClose ? 'bar.confirmClose' : 'action.close')}
                            {...(confirmClose
                                ? {
                                      open: confirmingClose,
                                      arrow: true,
                                      placement: 'bottom-start',
                                      disableHoverListener: true,
                                      disableFocusListener: true,
                                      disableTouchListener: true,
                                  }
                                : {})}
                        >
                            <IconButton
                                edge="start"
                                color="inherit"
                                className={
                                    confirmingClose
                                        ? `${classes.leftButton} ${classes.closeButtonConfirming}`
                                        : classes.leftButton
                                }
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
                                className={classes.leftButton}
                                onClick={handleDownloadMenuOpen}
                            >
                                <SaveAltIcon />
                            </IconButton>
                        </Tooltip>
                    )}
                    <Typography variant="h6" noWrap className={classes.title}>
                        {title}
                    </Typography>
                    <IconButton edge="end" color="inherit" onClick={handleMenuOpen}>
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
            <Popover
                disableEnforceFocus={true}
                open={menuOpen}
                anchorEl={menuAnchorEl}
                onClose={handleMenuClose}
                anchorOrigin={{
                    vertical: 'top',
                    horizontal: 'right',
                }}
                transformOrigin={{
                    vertical: 'top',
                    horizontal: 'right',
                }}
            >
                <List className={classes.menu} onMouseLeave={handleMenuClose} dense>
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
            </Popover>
        </>
    );
}
