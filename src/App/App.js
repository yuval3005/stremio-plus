// Copyright (C) 2017-2023 Smart code 203358507

require('spatial-navigation-polyfill');
const React = require('react');
const hebrewTitles = require('stremio/common/hebrewTitles');
const { useTranslation } = require('react-i18next');
const { useNavigate, useLocation, createPath } = require('react-router');
const { default: themes } = require('stremio/themes');
const { useCore } = require('stremio/core');
const { Routes, useGoBack } = require('stremio-router');
const { Chromecast, ServicesProvider, GamepadProvider } = require('stremio/services');
const { FullscreenProvider, ToastProvider, TooltipProvider, ShortcutsProvider, DiscordProvider, CONSTANTS, useBinaryState, useProfile, useStreamingServer, withCoreSuspender, usePlatform } = require('stremio/common');
const SearchParamsHandler = require('./SearchParamsHandler');
const DeepLinkHandler = require('./DeepLinkHandler');
const { default: ShellOpenHandler } = require('./ShellOpenHandler');
const { default: UpdaterBanner } = require('./UpdaterBanner');
const PlusUpdateBanner = require('./PlusUpdateBanner/PlusUpdateBanner');
const { default: ShortcutsModal } = require('./ShortcutsModal');
const { default: GamepadModal } = require('./GamepadModal');
const { default: ProfileSessionGate } = require('./ProfileSessionGate');
const { default: useInterfaceScale } = require('./useInterfaceScale');
const styles = require('./styles');

const ProtectedRoutes = withCoreSuspender(Routes);
const NAVIGATE_TABS_ROUTES = ['/', '/discover', '/library', '/suggestions', '/calendar', '/addons', '/settings'];

const App = () => {
    const core = useCore();
    const profile = useProfile();
    const changeInterfaceScale = useInterfaceScale(profile);
    const { i18n } = useTranslation();
    const { shell } = usePlatform();
    const location = useLocation();
    const navigate = useNavigate();
    const goBack = useGoBack();
    const locationPath = createPath(location);
    const previousPathRef = React.useRef(locationPath);
    const [gamepadSupportEnabled, setGamepadSupportEnabled] = React.useState(false);
    const services = React.useMemo(() => {
        return {
            chromecast: new Chromecast(),
        };
    }, []);
    const [shortcutModalOpen,, closeShortcutsModal, toggleShortcutModal] = useBinaryState(false);
    const [gamepadModalOpen,, closeGamepadModal, toggleGamepadModal] = useBinaryState(false);

    const onShortcut = React.useCallback((name, combo, key) => {
        switch (name) {
            case 'interfaceScale':
                changeInterfaceScale(['decrease', 'increase', 'reset'][combo]);
                break;
            case 'shortcuts':
                toggleShortcutModal();
                break;
            case 'gamepadGuide':
                toggleGamepadModal();
                break;
            case 'navigateSearch':
                navigate('/search');
                break;
            case 'navigateTabs': {
                const index = Number(key) - 1;
                if (index >= 0 && index < NAVIGATE_TABS_ROUTES.length)
                    navigate(NAVIGATE_TABS_ROUTES[index]);
                break;
            }
            case 'navigateHistory':
                if (combo === 0) {
                    goBack();
                } else {
                    navigate(1);
                }
                break;
        }
    }, [toggleShortcutModal, toggleGamepadModal, changeInterfaceScale, navigate, goBack]);

    React.useEffect(() => {
        const prevPath = previousPathRef.current;
        previousPathRef.current = locationPath;
        if (prevPath !== locationPath) {
            core.transport.analytics({
                event: 'LocationPathChanged',
                args: { prevPath }
            });
        }
    }, [locationPath, core.transport]);

    React.useEffect(() => {
        const onChromecastStateChange = () => {
            if (services.chromecast.active) {
                services.chromecast.transport.setOptions({
                    receiverApplicationId: CONSTANTS.CHROMECAST_RECEIVER_APP_ID,
                    autoJoinPolicy: chrome.cast.AutoJoinPolicy.PAGE_SCOPED,
                    resumeSavedSession: false,
                    language: null,
                    androidReceiverCompatible: true
                });
            }
        };
        services.chromecast.on('stateChanged', onChromecastStateChange);
        services.chromecast.start();

        window.services = services;
        return () => {
            services.chromecast.stop();
            services.chromecast.off('stateChanged', onChromecastStateChange);
        };
    }, [services]);

    React.useEffect(() => {
        if (typeof profile.settings?.interfaceLanguage === 'string') {
            i18n.changeLanguage(profile.settings.interfaceLanguage);
            // Layout stays left-to-right (mirroring broke menus); Hebrew text itself still reads right-to-left.
            document.documentElement.setAttribute('dir', 'ltr');
            hebrewTitles.setEnabled(hebrewTitles.isHebrew(profile.settings.interfaceLanguage));
        }

        if (typeof profile.settings?.interfaceTheme === 'string') {
            themes.set(profile.settings.interfaceTheme);
            const theme = themes.list().find(({ manifest }) => manifest.id === profile.settings.interfaceTheme);
            document.documentElement.setAttribute('data-color-scheme', theme?.manifest.scheme ?? 'dark');
        }

        if (typeof profile.settings?.gamepadSupport === 'boolean') {
            setGamepadSupportEnabled(profile.settings.gamepadSupport);
        }

        if (profile.settings?.quitOnClose && shell.state.windowClosed) {
            shell.send('quit');
        }
    }, [profile.settings, i18n, shell]);

    React.useEffect(() => {
        const onWindowFocus = () => {
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'PullAddonsFromAPI'
                }
            });
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'PullUserFromAPI',
                    args: {}
                }
            });
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'SyncLibraryWithAPI'
                }
            });
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'PullNotifications'
                }
            });
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'RemoteConfig',
                    args: {
                        action: 'Pull'
                    }
                }
            });
        };

        if (window.stremio_server_ipc_key) {
            core.transport.dispatch({
                action: 'StreamingServer',
                args: {
                    action: 'SetIpcKey',
                    args: window.stremio_server_ipc_key,
                },
            });
        }

        onWindowFocus();
        window.addEventListener('focus', onWindowFocus);

        return () => {
            window.removeEventListener('focus', onWindowFocus);
        };
    }, [core.transport]);

    // Android: the phone's/TV remote's Back button should go back one screen (not leave the app).
    const goBackRef = React.useRef(null);
    goBackRef.current = goBack;
    const pathnameRef = React.useRef('/');
    pathnameRef.current = location.pathname;
    React.useEffect(() => {
        // Capacitor only fills Plugins.App after JS registers it, so register it explicitly.
        const capacitor = window.Capacitor;
        let appPlugin = null;
        try {
            appPlugin = capacitor?.Plugins?.App ?? (typeof capacitor?.registerPlugin === 'function' ? capacitor.registerPlugin('App') : null);
        } catch (e) {
            appPlugin = null;
        }
        if (!appPlugin || typeof appPlugin.addListener !== 'function') return undefined;
        const registration = appPlugin.addListener('backButton', () => {
            if (pathnameRef.current === '/' || pathnameRef.current === '') {
                if (typeof appPlugin.minimizeApp === 'function') appPlugin.minimizeApp();
                return;
            }
            goBackRef.current();
        });
        return () => {
            Promise.resolve(registration).then((handle) => handle?.remove?.()).catch(() => {});
        };
    }, []);

    // The built-in streaming server can finish starting after the app does: if the first check failed,
    // ask again every few seconds (up to ~30 s) so the "streaming server unavailable" state clears itself.
    const streamingServerState = useStreamingServer();
    const streamingServerFailed = streamingServerState.settings !== null && streamingServerState.settings.type === 'Err';
    React.useEffect(() => {
        if (!streamingServerFailed) return undefined;
        let tries = 0;
        const timer = setInterval(() => {
            tries += 1;
            if (tries > 12) {
                clearInterval(timer);
                return;
            }
            core.transport.dispatch({ action: 'StreamingServer', args: { action: 'Reload' } });
        }, 2500);
        return () => clearInterval(timer);
    }, [streamingServerFailed, core.transport]);

    return (
        <ServicesProvider services={services}>
            <ToastProvider className={styles['toasts-container']}>
                <TooltipProvider className={styles['tooltip-container']}>
                    <GamepadProvider enabled={gamepadSupportEnabled} onGuide={toggleGamepadModal}>
                        <ShortcutsProvider onShortcut={onShortcut}>
                            <FullscreenProvider>
                                <DiscordProvider>
                                    {
                                        shortcutModalOpen && <ShortcutsModal onClose={closeShortcutsModal}/>
                                    }
                                    {
                                        gamepadModalOpen && <GamepadModal onClose={closeGamepadModal}/>
                                    }
                                    <SearchParamsHandler />
                                    <DeepLinkHandler />
                                    <ShellOpenHandler />
                                    <PlusUpdateBanner />
                                    <UpdaterBanner className={styles['updater-banner-container']} />
                                    <ProfileSessionGate>
                                        <ProtectedRoutes />
                                    </ProfileSessionGate>
                                </DiscordProvider>
                            </FullscreenProvider>
                        </ShortcutsProvider>
                    </GamepadProvider>
                </TooltipProvider>
            </ToastProvider>
        </ServicesProvider>
    );
};

module.exports = withCoreSuspender(App);
