import React, { useState } from 'react';
import { DriverProfile } from '../types';
import { createNewDriverProfile } from '../data/mockData';
import { loginDriverAccount, registerDriverAccount } from '../services/tripSyncService';
import { UserCheck, ShieldCheck, LogIn, Lock, Bike, Car, Package, UserPlus } from 'lucide-react';

function driverRowToProfile(driver: Record<string, any>): DriverProfile {
  const registeredServices = Array.isArray(driver.services_offered) && driver.services_offered.length > 0
    ? driver.services_offered
    : [driver.category === 'mototaxi' ? 'moto' : driver.category === 'delivery' ? 'delivery' : 'taxi'];
  const base = createNewDriverProfile({
    fullName: driver.full_name,
    cedula: driver.cedula,
    phone: driver.phone || '',
    email: driver.email || '',
    plateNumber: driver.plate_number || '',
    city: driver.city || '',
    servicesOffered: registeredServices,
  });
  return {
    ...base,
    id: String(driver.id),
    profilePhotoUrl: driver.profile_photo_url || '',
    rating: Number(driver.rating),
    totalTrips: Number(driver.total_trips),
    acceptanceRate: Number(driver.acceptance_rate),
    registeredServices,
    isVerifiedByVixy: Boolean(Number(driver.is_verified_by_vixy)),
    isApproved: Boolean(Number(driver.is_approved)),
    isActiveOnline: false,
    isSuspendedByBalance: Boolean(Number(driver.is_suspended_by_balance)),
    hasInitialRecharge: Boolean(Number(driver.has_initial_recharge)),
  };
}

interface LoginModalProps {
  isOpen: boolean;
  onLoginSuccess: (profile: DriverProfile) => void;
  onClose: () => void;
}

export const LoginModal: React.FC<LoginModalProps> = ({
  isOpen,
  onLoginSuccess,
  onClose,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [isLoading, setIsLoading] = useState(false);
  
  // Login State
  const [cedulaInput, setCedulaInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');

  // Register State
  const [regName, setRegName] = useState('');
  const [regCedula, setRegCedula] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regPlate, setRegPlate] = useState('');
  const [regVehicleModel, setRegVehicleModel] = useState('');
  const [regCity, setRegCity] = useState('Caracas, Distrito Capital');
  const [regServiceMoto, setRegServiceMoto] = useState(true);
  const [regServiceTaxi, setRegServiceTaxi] = useState(true);
  const [regServiceDelivery, setRegServiceDelivery] = useState(true);

  if (!isOpen) return null;

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cedulaInput || !passwordInput) {
      alert('Por favor ingresa tu Cédula de Identidad y contraseña para iniciar sesión.');
      return;
    }

    setIsLoading(true);

    const formattedCedula = cedulaInput.toUpperCase().startsWith('V-') || cedulaInput.toUpperCase().startsWith('E-')
      ? cedulaInput.toUpperCase()
      : `V-${cedulaInput.trim()}`;

    try {
      const { authToken, driver } = await loginDriverAccount(formattedCedula, passwordInput);
      localStorage.setItem('vixy_driver_auth_token', authToken);
      onLoginSuccess(driverRowToProfile(driver));
    } catch (error) {
      alert(error instanceof Error ? error.message : 'No se pudo contactar el servicio web.');
    }
    setIsLoading(false);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regName || !regCedula || !regPlate || !regPassword) {
      alert('Por favor completa los campos obligatorios: Nombre Completo, Cédula, Contraseña y Placa de Vehículo.');
      return;
    }
    if (regPassword.length < 6) {
      alert('La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    if (regPlate.trim().replace(/[^A-Za-z0-9]/g, '').toUpperCase() === regCedula.trim().replace(/[^A-Za-z0-9]/g, '').toUpperCase()) {
      alert('La placa del vehículo no puede ser igual a tu cédula de identidad.');
      return;
    }

    setIsLoading(true);

    const services: ('moto' | 'taxi' | 'delivery')[] = [];
    if (regServiceMoto) services.push('moto');
    if (regServiceTaxi) services.push('taxi');
    if (regServiceDelivery) services.push('delivery');

    const formattedCedula = regCedula.toUpperCase().startsWith('V-') || regCedula.toUpperCase().startsWith('E-')
      ? regCedula.toUpperCase()
      : `V-${regCedula.trim()}`;

    try {
      const { authToken, driver } = await registerDriverAccount({
        cedula: formattedCedula,
        password: regPassword,
        fullName: regName,
        phone: regPhone,
        email: regEmail,
        plate: regPlate.trim().toUpperCase(),
        city: regCity,
        servicesOffered: services.length > 0 ? services : ['taxi'],
      });
      localStorage.setItem('vixy_driver_auth_token', authToken);
      const newProfile = {
        ...driverRowToProfile(driver),
        registeredServices: services.length > 0 ? services : ['taxi'],
        servicesOffered: services.length > 0 ? services : ['taxi'],
      };
      onLoginSuccess(newProfile);
    } catch (error) {
      alert(error instanceof Error ? error.message : 'No se pudo registrar el conductor en el servidor central.');
    }
    setIsLoading(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/90 backdrop-blur-md animate-fade-in">
      <div className="relative w-full max-w-md bg-zinc-900 border-2 border-purple-600 rounded-3xl p-6 shadow-2xl text-zinc-100 space-y-5">
        
        {/* Header */}
        <div className="text-center space-y-1">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-purple-700 to-fuchsia-600 flex items-center justify-center text-white font-black italic text-xl mx-auto shadow-lg shadow-purple-900">
            VX
          </div>
          <h3 className="text-xl font-black text-white">Vixy Driver Venezuela</h3>
          <p className="text-xs text-zinc-400">
            {mode === 'login' ? 'Acceso para Conductores Registrados' : 'Registro Oficial de Conductor Vixy (Legal INTT)'}
          </p>
        </div>

        {/* Mode Switcher */}
        <div className="flex bg-zinc-950 p-1 rounded-xl border border-zinc-800 text-xs">
          <button
            onClick={() => setMode('register')}
            className={`flex-1 py-2 rounded-lg font-bold transition-all flex items-center justify-center gap-1.5 ${
              mode === 'register' ? 'bg-purple-600 text-white shadow-md' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Nuevo Registro</span>
          </button>
          <button
            onClick={() => setMode('login')}
            className={`flex-1 py-2 rounded-lg font-bold transition-all flex items-center justify-center gap-1.5 ${
              mode === 'login' ? 'bg-purple-600 text-white shadow-md' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Iniciar Sesión</span>
          </button>
        </div>

        {/* Form Mode 1: Login */}
        {mode === 'login' && (
          <form onSubmit={handleLoginSubmit} className="space-y-4 text-xs">
            <div className="space-y-1">
              <label className="font-bold text-zinc-300">Cédula de Identidad (V- / E-):</label>
              <input
                type="text"
                required
                value={cedulaInput}
                onChange={(e) => setCedulaInput(e.target.value)}
                placeholder="Ej: V-20145890"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2.5 text-xs text-white font-mono focus:border-purple-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="font-bold text-zinc-300">Contraseña:</label>
              <input
                type="password"
                required
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2.5 text-xs text-white font-mono focus:border-purple-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-extrabold py-3 rounded-xl text-xs shadow-lg shadow-purple-950 flex items-center justify-center gap-2 active:scale-95 transition-all"
            >
              <LogIn className="w-4 h-4" />
              <span>{isLoading ? 'Verificando...' : 'Ingresar a Vixy Driver'}</span>
            </button>
          </form>
        )}

        {/* Form Mode 2: Register */}
        {mode === 'register' && (
          <form onSubmit={handleRegisterSubmit} className="space-y-3 text-xs max-h-[55vh] overflow-y-auto pr-1 scrollbar-thin">
            <div className="space-y-1">
              <label className="font-bold text-zinc-300">Nombre Completo Conductor *:</label>
              <input
                type="text"
                required
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                placeholder="Ej: Juan Antonio Rodríguez"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="font-bold text-zinc-300">Cédula (V-/E-) *:</label>
                <input
                  type="text"
                  required
                  value={regCedula}
                  onChange={(e) => setRegCedula(e.target.value)}
                  placeholder="V-18902834"
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white font-mono focus:border-purple-500 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-purple-300">Placa Vehículo (INTT) *:</label>
                <input
                  type="text"
                  required
                  value={regPlate}
                  onChange={(e) => setRegPlate(e.target.value.toUpperCase())}
                  placeholder="AB1C23D"
                  className="w-full bg-zinc-950 border border-purple-500/80 rounded-xl px-3 py-2 text-xs text-white font-mono font-bold focus:border-purple-400 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="font-bold text-zinc-300">Contraseña (mín. 6 caracteres) *:</label>
              <input
                type="password"
                required
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white font-mono focus:border-purple-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="font-bold text-zinc-300">Teléfono (WhatsApp):</label>
                <input
                  type="text"
                  value={regPhone}
                  onChange={(e) => setRegPhone(e.target.value)}
                  placeholder="+58 412-9988776"
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white font-mono focus:border-purple-500 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-zinc-300">Modelo del Vehículo:</label>
                <input
                  type="text"
                  value={regVehicleModel}
                  onChange={(e) => setRegVehicleModel(e.target.value)}
                  placeholder="Bera SBR 150 / Aveo"
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="font-bold text-zinc-300">Ciudad de Operación:</label>
              <input
                type="text"
                value={regCity}
                onChange={(e) => setRegCity(e.target.value)}
                placeholder="Caracas, Valencia, Maracaibo..."
                className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
              />
            </div>

            {/* Services Checkboxes */}
            <div className="space-y-1">
              <label className="font-bold text-zinc-300">Servicios Habilitados:</label>
              <div className="grid grid-cols-3 gap-2">
                <label className={`p-2 rounded-xl border text-center cursor-pointer transition-all ${regServiceMoto ? 'bg-purple-950 border-purple-600 text-white' : 'bg-zinc-950 border-zinc-800 text-zinc-500'}`}>
                  <input type="checkbox" checked={regServiceMoto} onChange={(e) => setRegServiceMoto(e.target.checked)} className="hidden" />
                  <span className="font-bold block text-[11px]">🏍️ Moto</span>
                </label>
                <label className={`p-2 rounded-xl border text-center cursor-pointer transition-all ${regServiceTaxi ? 'bg-purple-950 border-purple-600 text-white' : 'bg-zinc-950 border-zinc-800 text-zinc-500'}`}>
                  <input type="checkbox" checked={regServiceTaxi} onChange={(e) => setRegServiceTaxi(e.target.checked)} className="hidden" />
                  <span className="font-bold block text-[11px]">🚗 Taxi</span>
                </label>
                <label className={`p-2 rounded-xl border text-center cursor-pointer transition-all ${regServiceDelivery ? 'bg-purple-950 border-purple-600 text-white' : 'bg-zinc-950 border-zinc-800 text-zinc-500'}`}>
                  <input type="checkbox" checked={regServiceDelivery} onChange={(e) => setRegServiceDelivery(e.target.checked)} className="hidden" />
                  <span className="font-bold block text-[11px]">📦 Delivery</span>
                </label>
              </div>
            </div>

            <div className="bg-purple-950/60 border border-purple-700/60 p-2.5 rounded-xl text-[11px] text-purple-200 space-y-1">
              <strong className="text-purple-300 block">✓ Registro pendiente de validación central</strong>
              <p className="text-zinc-300">
                Al registrarte se crea tu perfil oficial con tu número de Placa de Vehículo y Cédula en el servidor central.
              </p>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-extrabold py-3 rounded-xl text-xs shadow-lg shadow-purple-950 active:scale-95 transition-all"
            >
              {isLoading ? 'Registrando...' : 'Registrar Conductor e Iniciar'}
            </button>
          </form>
        )}

      </div>
    </div>
  );
};
