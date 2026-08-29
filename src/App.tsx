import React, { useState, useEffect } from 'react';
import { Geolocation } from '@capacitor/geolocation';
import { 
  DriverProfile, 
  TabType, 
  TripService, 
  TripStatus, 
  WalletTransaction 
} from './types';
import { 
  INITIAL_DRIVER_PROFILE, 
  INITIAL_WALLET_TRANSACTIONS, 
  COMMISSION_PERCENTAGE, 
  MIN_BALANCE_THRESHOLD 
} from './data/mockData';
import { APP_THEMES, AppTheme } from './data/themes';
import { Navbar } from './components/Navbar';
import { MapContainer } from './components/MapContainer';
import { DriverPresentationCardModal } from './components/DriverPresentationCardModal';
import { IncomingTripModal } from './components/IncomingTripModal';
import { ActiveTripCard } from './components/ActiveTripCard';
import { PanicModal } from './components/PanicModal';
import { PassengerRatingModal } from './components/PassengerRatingModal';
import { WalletView } from './components/WalletView';
import { ProfileView } from './components/ProfileView';
import { SupportView } from './components/SupportView';
import { FaqView } from './components/FaqView';
import { LoginModal } from './components/LoginModal';
import { ThemeSelectorModal } from './components/ThemeSelectorModal';
import { AdminInterconnectionModal } from './components/AdminInterconnectionModal';
import { DebugConsoleModal } from './components/DebugConsoleModal';
import { UniversityTariffModal } from './components/UniversityTariffModal';
import {
  acceptTripInAdmin,
  syncDriverProfileToAdmin,
  syncTripLedgerToAdmin,
  updateTripStatusInAdmin,
} from './services/adminIntegrationService';
import {
  acceptRideOnServer,
  fetchWalletSummary,
  rejectRideOnServer,
  reportDriverLocation,
  reportEmergencyToServer,
  fetchSystemConfig,
  subscribeToIncomingRides,
  submitPassengerRatingToServer,
  syncDriverPresenceToServer,
  updateRideStatusOnServer,
} from './services/tripSyncService';
import { loadAppConfig, saveAppConfig } from './config/appConfig';

export default function App() {
  const [appConfig, setAppConfig] = useState(() => loadAppConfig());
  const [debugInfoVisible, setDebugInfoVisible] = useState(() => loadAppConfig().debugMode);

  // Core app state persisted locally and synchronized with the central API.
  const [profile, setProfile] = useState<DriverProfile>(() => {
    const saved = localStorage.getItem('vixy_driver_profile');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error('Error parsing stored profile:', e);
      }
    }
    return INITIAL_DRIVER_PROFILE;
  });

  const [balanceUsd, setBalanceUsd] = useState<number>(() => {
    const savedProfile = localStorage.getItem('vixy_driver_profile');
    if (savedProfile) {
      try {
        const parsed = JSON.parse(savedProfile);
        return parsed.hasInitialRecharge ? 10.00 : 0.00;
      } catch (e) {}
    }
    return 0.00;
  });

  const [transactions, setTransactions] = useState<WalletTransaction[]>(INITIAL_WALLET_TRANSACTIONS);
  const [systemConfig, setSystemConfig] = useState<Record<string, string>>({});
  const [currentTab, setCurrentTab] = useState<TabType>('map');
  
  // Theme State (10 Theme Options)
  const [currentThemeId, setCurrentThemeId] = useState<string>('vixy-cyber-purple');
  const [isThemeModalOpen, setIsThemeModalOpen] = useState(false);
  const currentTheme = APP_THEMES.find((t) => t.id === currentThemeId) || APP_THEMES[0];

  // Trip & Map State
  const [activeTrip, setActiveTrip] = useState<TripService | null>(null);
  const [incomingTripOffer, setIncomingTripOffer] = useState<TripService | null>(null);
  const [driverPosition, setDriverPosition] = useState({ lat: 10.4965, lng: -66.8530 }); // Caracas
  
  // Modals
  const [isPresentationCardOpen, setIsPresentationCardOpen] = useState(false);
  const [isPanicModalOpen, setIsPanicModalOpen] = useState(false);
  const [isRatingModalOpen, setIsRatingModalOpen] = useState(false);
  const [completedTripForRating, setCompletedTripForRating] = useState<TripService | null>(null);
  const [isUniversityModalOpen, setIsUniversityModalOpen] = useState(false);
  
  // Open login/register modal automatically if no user is saved in localStorage
  const [isLoginModalOpen, setIsLoginModalOpen] = useState<boolean>(() => {
    return !localStorage.getItem('vixy_driver_profile');
  });
  
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [isDebugConsoleOpen, setIsDebugConsoleOpen] = useState(false);

  const isDetenido = balanceUsd < MIN_BALANCE_THRESHOLD;
  const appId = profile.cedula ? `vixy-driver-${profile.cedula}` : 'vixy-driver-unregistered';

  // Keep the central API as the only synchronization path.
  useEffect(() => {
    if (appConfig.debugMode) {
      console.info('[Vixy Debug]', {
        appName: appConfig.appName,
        logoUrl: appConfig.logoUrl,
        interconnectionKeyConfigured: Boolean(appConfig.interconnectionKey),
      });
    }
  }, [appConfig.debugMode, appConfig.appName, appConfig.logoUrl, appConfig.interconnectionKey]);

  // Auto-enforce "Estado Detenido" if balance drops below -$0.50
  useEffect(() => {
    if (isDetenido && profile.isActiveOnline) {
      const updated = { ...profile, isActiveOnline: false, isSuspendedByBalance: true };
      setProfile(updated);
      syncDriverProfileToAdmin(updated);
      if (activeTrip) {
        alert('ADVERTENCIA: Tu saldo ha caído por debajo de -$0.50 USD. Estás en Estado Detenido.');
      }
    }
  }, [balanceUsd, isDetenido]);

  // Real GPS tracking: request permission and follow the device location so
  // the driver's actual position (not a simulated point) is used both on the
  // map and when broadcasting presence to the central API. Falls back silently to
  // the last known position (e.g. on web preview without GPS hardware).
  useEffect(() => {
    let watchId: string | null = null;
    let cancelled = false;

    const startWatching = async () => {
      try {
        const permission = await Geolocation.checkPermissions();
        if (permission.location !== 'granted' && permission.coarseLocation !== 'granted') {
          const requested = await Geolocation.requestPermissions();
          if (requested.location !== 'granted' && requested.coarseLocation !== 'granted') {
            console.warn('[Vixy GPS] Permiso de ubicación no concedido; el conductor no podrá recibir solicitudes.');
            return;
          }
        }

        watchId = await Geolocation.watchPosition(
          { enableHighAccuracy: true, timeout: 15000 },
          (position, err) => {
            if (cancelled || err || !position) return;
            setDriverPosition({ lat: position.coords.latitude, lng: position.coords.longitude });
          },
        );
      } catch (error) {
        console.warn('[Vixy GPS] No se pudo activar el GPS del dispositivo:', error);
      }
    };

    startWatching();

    return () => {
      cancelled = true;
      if (watchId) Geolocation.clearWatch({ id: watchId }).catch(() => {});
    };
  }, []);

  // Broadcast presence (online status + live GPS) to the central API so the
  // passenger app can see this driver, and keep the wallet/verification
  // admin API in sync too. Also persists a real GPS heartbeat + history row
  // (vixy_driver_locations) so the admin panel can track live position.
  useEffect(() => {
    if (!profile.isActiveOnline) return;
    syncDriverPresenceToServer(profile, driverPosition);
    reportDriverLocation(profile.cedula, driverPosition, profile.isActiveOnline, activeTrip?.id);
    const intervalId = window.setInterval(() => {
      syncDriverPresenceToServer(profile, driverPosition);
      reportDriverLocation(profile.cedula, driverPosition, profile.isActiveOnline, activeTrip?.id);
    }, 8000);
    return () => window.clearInterval(intervalId);
  }, [profile.isActiveOnline, profile.id, driverPosition, activeTrip?.id]);

  // Listen in near real time for passenger trip requests published to MySQL
  // (the same channel the Vixy Passenger app writes to via /rides).
  useEffect(() => {
    if (!profile.isActiveOnline || activeTrip || incomingTripOffer || isDetenido) return;
    if (profile.servicesOffered.length === 0) return;

    const unsubscribe = subscribeToIncomingRides(profile.servicesOffered, (trip) => {
      setIncomingTripOffer((current) => current || trip);
    });

    return () => unsubscribe();
  }, [profile.isActiveOnline, activeTrip, incomingTripOffer, isDetenido, profile.servicesOffered]);

  // Toggle Driver Online / Offline
  const handleToggleOnline = () => {
    if (profile.isApproved !== true) {
      alert('Tu cuenta aún está pendiente de aprobación por el servicio web.');
      return;
    }
    if (isDetenido) {
      alert('NO PUEDES CONECTARTE: Tu saldo es menor a -$0.50 USD. Por favor realiza una recarga en la cartera.');
      setCurrentTab('wallet');
      return;
    }
    if (!profile.hasInitialRecharge) {
      alert('REQUISITO NUEVO USUARIO: Debes realizar una recarga mínima inicial de $5.00 USD para activar recepción de viajes.');
      setCurrentTab('wallet');
      return;
    }

    const updatedOnline = !profile.isActiveOnline;
    const updatedProfile = { ...profile, isActiveOnline: updatedOnline };
    setProfile(updatedProfile);
    syncDriverProfileToAdmin(updatedProfile); // Transmit to https://vhixy.site/
  };

  useEffect(() => {
    const controller = new AbortController();

    const pollCommands = async () => {
      try {
        const response = await fetch(`${appConfig.adminBaseUrl}/php-api/api/commands/queue.php?appId=${encodeURIComponent(appId)}`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });

        if (!response.ok) return;

        const data = await response.json();
        const commands = Array.isArray(data.commands) ? data.commands : [];

        for (const cmd of commands) {
          if (!cmd?.command) continue;

          console.info('[Vixy Command]', cmd);

          switch (cmd.command) {
            case 'ping':
              break;
            case 'toggle_online':
              handleToggleOnline();
              break;
            case 'set_tab':
              if (typeof cmd.payload?.tab === 'string') {
                setCurrentTab(cmd.payload.tab as TabType);
              }
              break;
            case 'show_debug':
              setDebugInfoVisible(true);
              break;
            case 'hide_debug':
              setDebugInfoVisible(false);
              break;
            default:
              console.warn('[Vixy Command] Comando no soportado', cmd.command);
          }
        }
      } catch {
        // La app reintentará en el siguiente ciclo de polling.
      }
    };

    pollCommands();
    const intervalId = window.setInterval(pollCommands, 5000);

    return () => {
      controller.abort();
      window.clearInterval(intervalId);
    };
  }, [appConfig.adminBaseUrl, appId]);

  // Accept incoming trip offer. MySQL is the source of truth (it is the
  // same /rides doc the passenger app is watching); the php-api call is
  // best-effort only, for the vhixy.site admin ledger.
  const handleAcceptTrip = async (trip: TripService) => {
    const accepted = await acceptRideOnServer(trip.id, profile);
    if (!accepted) {
      setIncomingTripOffer(null);
      alert('Este viaje ya fue tomado o no está disponible.');
      return;
    }

    acceptTripInAdmin(trip.id, profile.cedula).catch(() => {});

    setIncomingTripOffer(null);
    const acceptedTrip: TripService = {
      ...trip,
      status: 'accepted',
    };
    setActiveTrip(acceptedTrip);
    setCurrentTab('map');

    // Auto open presentation card notification preview
    setIsPresentationCardOpen(true);
  };

  // Reject incoming trip offer; the rejection is logged server-side (vixy_trip_events)
  const handleRejectTrip = () => {
    if (incomingTripOffer) {
      rejectRideOnServer(incomingTripOffer.id, profile.cedula);
    }
    setIncomingTripOffer(null);
  };

  // Step the active trip forward and persist each transition centrally.
  const handleSimulateStep = async () => {
    if (!activeTrip) return;

    if (activeTrip.status === 'accepted' || activeTrip.status === 'en_camino_pasajero') {
      // Move driver closer to pickup
      setDriverPosition({
        lat: activeTrip.pickupLocation.lat,
        lng: activeTrip.pickupLocation.lng,
      });
      await handleUpdateTripStatus('en_punto_recogida');
    } else if (activeTrip.status === 'en_punto_recogida') {
      await handleUpdateTripStatus('en_trayecto_destino');
    } else if (activeTrip.status === 'en_trayecto_destino') {
      // Move driver to destination
      setDriverPosition({
        lat: activeTrip.dropoffLocation.lat,
        lng: activeTrip.dropoffLocation.lng,
      });
      const updated = await updateRideStatusOnServer(activeTrip.id, 'completed');
      updateTripStatusInAdmin(activeTrip.id, 'completed').catch(() => {});
      if (updated) handleCompleteTrip({ ...activeTrip, status: 'completed' });
    }
  };

  // Update active trip status in the central API.
  const handleUpdateTripStatus = async (newStatus: TripStatus) => {
    if (!activeTrip) return;
    if (await updateRideStatusOnServer(activeTrip.id, newStatus)) {
      setActiveTrip({ ...activeTrip, status: newStatus });
    }
    updateTripStatusInAdmin(activeTrip.id, newStatus).catch(() => {});
  };

  // Cancel trip
  const handleCancelTrip = async (reason: string) => {
    if (!activeTrip) return;
    const cancelled = await updateRideStatusOnServer(activeTrip.id, 'cancelled', reason);
    if (!cancelled) {
      alert('No se pudo registrar la cancelación en el servicio central.');
      return;
    }
    updateTripStatusInAdmin(activeTrip.id, 'cancelled', reason).catch(() => {});
    alert(`Viaje cancelado por el conductor. Motivo: ${reason}`);
    setActiveTrip(null);
  };

  // Complete Trip & Process Commission (Deducción del 10% fija)
  const handleCompleteTrip = (tripToComplete?: TripService) => {
    const completedTrip = tripToComplete || activeTrip;
    if (!completedTrip) return;

    const commissionFee = completedTrip.commissionFeeUsd; // 10%
    const newBalance = balanceUsd - commissionFee;

    setBalanceUsd(newBalance);

    // Record commission fee transaction
    const newTx: WalletTransaction = {
      id: `tx-comm-${Date.now().toString().slice(-4)}`,
      date: new Date().toISOString().split('T')[0],
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      type: 'commission_fee',
      amountUsd: -commissionFee,
      description: `Comisión Vixy (10%) - Viaje #${completedTrip.id}`,
      status: 'completed',
    };

    setTransactions((prev) => [newTx, ...prev]);

    // Transmit trip ledger and 10% commission entry to https://vhixy.site/
    syncTripLedgerToAdmin(completedTrip);

    // Open rating modal
    setCompletedTripForRating(completedTrip);
    setIsRatingModalOpen(true);
    setActiveTrip(null);
  };

  // Submit passenger rating
  const handleSubmitPassengerRating = (rating: number, feedback: string) => {
    if (completedTripForRating) {
      submitPassengerRatingToServer(completedTripForRating.id, rating, feedback);
    }
    setIsRatingModalOpen(false);
    setCompletedTripForRating(null);
    const updated = { ...profile, totalTrips: profile.totalTrips + 1 };
    setProfile(updated);
    syncDriverProfileToAdmin(updated);
  };

  // Wallet recharge transaction
  const handleAddTransaction = (tx: WalletTransaction) => {
    setTransactions((prev) => [tx, ...prev]);
    setBalanceUsd((prev) => prev + tx.amountUsd);

    // If new user, set initial recharge true
    if (!profile.hasInitialRecharge) {
      const updated = { ...profile, hasInitialRecharge: true };
      setProfile(updated);
      syncDriverProfileToAdmin(updated);
    }
  };

  // Load the real wallet balance + transaction history from MySQL (source of truth).
  useEffect(() => {
    if (!profile.cedula) return;
    let cancelled = false;
    fetchWalletSummary(profile.cedula).then((summary) => {
      if (cancelled || !summary) return;
      setBalanceUsd(summary.balanceUsd);
      setTransactions(summary.transactions);
    });
    return () => { cancelled = true; };
  }, [profile.cedula]);

  useEffect(() => {
    fetchSystemConfig().then(setSystemConfig);
  }, []);

  // Sends a real, non-simulated emergency alert (SOS/robo/accidente) with live GPS.
  const handleSendEmergencyAlert = (type: 'robo' | 'accidente') => {
    return reportEmergencyToServer(profile.cedula, type, driverPosition, activeTrip?.id);
  };

  // Account login/logout switcher
  const handleLoginSuccess = async (newProfile: DriverProfile) => {
    setProfile(newProfile);
    localStorage.setItem('vixy_driver_profile', JSON.stringify(newProfile));
    const result = await syncDriverProfileToAdmin(newProfile);
    if (!result.success) {
      alert(`No se pudo registrar el conductor en el servidor central: ${result.message}`);
    }
    syncDriverPresenceToServer(newProfile, driverPosition);
    setIsLoginModalOpen(false);
    setBalanceUsd(newProfile.hasInitialRecharge ? 10.00 : 0.00);
  };

  const handleProfileUpdate = (updated: DriverProfile) => {
    setProfile(updated);
    localStorage.setItem('vixy_driver_profile', JSON.stringify(updated));
    syncDriverProfileToAdmin(updated);
  };

  const handleConfigChange = (updates: Partial<typeof appConfig>) => {
    const nextConfig = saveAppConfig(updates);
    setAppConfig(nextConfig);
    setDebugInfoVisible(nextConfig.debugMode);
  };

  const handleLogout = () => {
    localStorage.removeItem('vixy_driver_profile');
    setProfile(INITIAL_DRIVER_PROFILE);
    setBalanceUsd(0.00);
    setIsLoginModalOpen(true);
  };

  return (
    <div className={`min-h-screen ${currentTheme.bgClass} flex flex-col font-['Plus_Jakarta_Sans',sans-serif] transition-colors duration-300 selection:bg-purple-600 selection:text-white relative overflow-hidden`}>
      <div className="absolute inset-0 z-0" />
      
      {/* Navbar with Dedicated Navigation Buttons, Theme Switcher & Commission Banner */}
      <Navbar
        profile={profile}
        balance={balanceUsd}
        currentTab={currentTab}
        onTabChange={setCurrentTab}
        onToggleOnline={handleToggleOnline}
        onOpenPresentationCard={() => setIsPresentationCardOpen(true)}
        onLogout={handleLogout}
        onOpenThemeModal={() => setIsThemeModalOpen(true)}
        onOpenAdminModal={() => setIsAdminModalOpen(true)}
        onOpenUniversityModal={() => setIsUniversityModalOpen(true)}
        onOpenDebugConsole={() => setIsDebugConsoleOpen(true)}
        currentTheme={currentTheme}
        appConfig={appConfig}
      />

      {/* Main Content Area */}
      <main className="flex-1 p-3 sm:p-6 pb-24 sm:pb-6 max-w-7xl w-full mx-auto space-y-4">
        {debugInfoVisible && (
          <div className="rounded-2xl border border-cyan-800/70 bg-cyan-950/60 p-3 text-xs text-cyan-100 shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold">Modo debug activo</span>
              <span className="font-mono">{appConfig.appName} • {appConfig.appSubtitle}</span>
            </div>
            <p className="mt-1 text-cyan-200/90">
              Branding: {appConfig.logoUrl} • Interconexión: {appConfig.interconnectionKey ? 'configurada' : 'sin configurar'}
            </p>
          </div>
        )}
        
        {/* TAB 1: MAP & TRIP RECEIVING ENGINE */}
        {currentTab === 'map' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            
            {/* Map Canvas (Col 2/3) */}
            <div className="lg:col-span-2">
              <MapContainer
                activeTrip={activeTrip}
                driverPosition={driverPosition}
                isOnline={profile.isActiveOnline}
                isDetenido={isDetenido}
                onSimulateStep={handleSimulateStep}
                onCenterDriver={() => {}}
              />
            </div>

            {/* Active Trip Sidebar or Controls (Col 1/3) */}
            <div className="space-y-4">
              {activeTrip ? (
                <ActiveTripCard
                  trip={activeTrip}
                  onUpdateStatus={handleUpdateTripStatus}
                  onCancelTrip={handleCancelTrip}
                  onOpenPanicModal={() => setIsPanicModalOpen(true)}
                  onCompleteTripAndRate={handleCompleteTrip}
                />
              ) : (
                <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 text-center space-y-4 shadow-xl">
                  <div className="w-16 h-16 rounded-2xl bg-purple-950 border border-purple-600/50 flex items-center justify-center text-purple-400 mx-auto shadow-lg">
                    <span className="text-2xl font-black italic">VX</span>
                  </div>

                  <div>
                    <h3 className="font-extrabold text-white text-base">Panel del Conductor Vixy</h3>
                    <p className="text-xs text-zinc-400 mt-1">
                      {profile.isActiveOnline
                        ? 'En línea buscando servicios cercanos en Caracas...'
                        : 'Conéctate con el botón superior para empezar a recibir viajes'}
                    </p>
                  </div>

                  {/* Active Services List */}
                  <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800 text-xs text-left space-y-2">
                    <div className="text-[10px] font-bold uppercase text-purple-300">Servicios que recibes:</div>
                    <div className="flex flex-wrap gap-1.5">
                      {profile.servicesOffered.map((srv) => (
                        <span key={srv} className="bg-purple-950 text-purple-200 border border-purple-800 px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase">
                          • {srv}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Presentation Card Quick Trigger */}
                  <button
                    onClick={() => setIsPresentationCardOpen(true)}
                    className="w-full bg-zinc-800 hover:bg-zinc-700 text-purple-300 font-bold py-2.5 rounded-xl text-xs border border-purple-900/60 transition-all flex items-center justify-center gap-2"
                  >
                    <span>Ver Mi Tarjeta de Presentación & Placa</span>
                  </button>
                </div>
              )}
            </div>

          </div>
        )}

        {/* TAB 2: CARTERA DE SALDO */}
        {currentTab === 'wallet' && (
          <WalletView
            profile={profile}
            balance={balanceUsd}
            transactions={transactions}
            onAddTransaction={handleAddTransaction}
          />
        )}

        {/* TAB 3: PERFIL & DOCUMENTOS LEY TRÁNSITO */}
        {currentTab === 'profile' && (
          <ProfileView
            profile={profile}
            onUpdateProfile={handleProfileUpdate}
            onOpenPresentationCard={() => setIsPresentationCardOpen(true)}
          />
        )}

        {/* TAB 4: SOPORTE AL CONDUCTOR */}
        {currentTab === 'support' && (
          <SupportView systemConfig={systemConfig} />
        )}

        {/* TAB 5: PREGUNTAS FRECUENTES */}
        {currentTab === 'faq' && (
          <FaqView />
        )}

      </main>

      {/* MODALS */}
      
      {/* Driver Presentation Card Modal */}
      <DriverPresentationCardModal
        isOpen={isPresentationCardOpen}
        onClose={() => setIsPresentationCardOpen(false)}
        profile={profile}
      />

      {/* Incoming Service Offer Popup Modal */}
      <IncomingTripModal
        trip={incomingTripOffer}
        onAccept={handleAcceptTrip}
        onReject={handleRejectTrip}
      />

      {/* Stealth Discrete Panic Button Modal (Robo o Accidente) */}
      <PanicModal
        isOpen={isPanicModalOpen}
        onClose={() => setIsPanicModalOpen(false)}
        driverLocation={driverPosition}
        onSendAlert={handleSendEmergencyAlert}
      />

      {/* Post-Trip Passenger Rating Modal */}
      {isRatingModalOpen && completedTripForRating && (
        <PassengerRatingModal
          trip={completedTripForRating}
          onSubmitRating={handleSubmitPassengerRating}
        />
      )}

      {/* Account Login / Registration Switcher Modal */}
      <LoginModal
        isOpen={isLoginModalOpen}
        onLoginSuccess={handleLoginSuccess}
        onClose={() => setIsLoginModalOpen(false)}
      />

      {/* Debug Console: verifies real connectivity + requests being emitted */}
      <DebugConsoleModal
        isOpen={isDebugConsoleOpen}
        onClose={() => setIsDebugConsoleOpen(false)}
        profile={profile}
        driverPosition={driverPosition}
      />

      {/* 10 Theme Selector Modal */}
      <ThemeSelectorModal
        isOpen={isThemeModalOpen}
        onClose={() => setIsThemeModalOpen(false)}
        currentThemeId={currentThemeId}
        onSelectTheme={setCurrentThemeId}
      />

      {/* Central Admin Platform Interconnection Modal (https://vhixy.site/) */}
      <AdminInterconnectionModal
        isOpen={isAdminModalOpen}
        onClose={() => setIsAdminModalOpen(false)}
        profile={profile}
        appConfig={appConfig}
        onConfigChange={handleConfigChange}
      />

      {/* University Student Tariff Notification Modal */}
      <UniversityTariffModal
        isOpen={isUniversityModalOpen}
        onClose={() => setIsUniversityModalOpen(false)}
      />

    </div>
  );
}
