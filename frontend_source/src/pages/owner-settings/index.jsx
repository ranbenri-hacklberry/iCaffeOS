import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { BadgeCheck, HardDrive, ArrowRight, CheckCircle, Loader2, Sparkles, Settings as SettingsIcon, ShoppingCart, Users, FileText, UserCog, PlugZap } from 'lucide-react';
import SalesDashboard from '@/components/manager/SalesDashboard';
import WeeklyReport from '@/components/manager/WeeklyReport';
import EmployeeManager from '@/components/manager/EmployeeManager';
import CustomersManager from '@/components/manager/CustomersManager';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
// Temporarily removed react-i18next due to UI freezing issues
import GoogleConnectButton from '@/components/GoogleConnectButton';
import AccountantAccess from '@/components/settings/AccountantAccess';
import IntegrationsPanel from '@/components/integrations/IntegrationsPanel';
import MediaUsagePanel from '@/components/integrations/MediaUsagePanel';
import ApiValidationSettings from '@/components/settings/ApiValidationSettings';
import SecuritySettings from '@/components/settings/SecuritySettings';
import { tr, uiDir, getLang, setLang, LANGUAGES } from '@/lib/i18n/tr';

const OwnerSettings = () => {
    const navigate = useNavigate();
    const { currentUser } = useAuth();
    // Removed: const { t, i18n } = useTranslation();

    const t = (key) => {
        const translations = {
            'title': tr("ניהול והגדרות"),
            'subtitle': tr("הזמנות, לקוחות, דוחות, עובדים וחיבורים"),
            'geminiSaveSuccess': tr("✅ מפתח Gemini נשמר בהצלחה!"),
            'grokSaveSuccess': tr("✅ מפתח Grok נשמר בהצלחה!"),
            'saveError': tr("❌ שגיאה בשמירת המפתח"),
            'comingSoon': tr("בקרוב"),
            'language': tr("שפה")
        };
        return translations[key] || key;
    };

    // Management tabs (moved here from the old "advanced info" cockpit, plus the customer list)
    const MANAGEMENT_TABS = [
        { id: 'settings', label: tr("הגדרות"), icon: SettingsIcon },
        { id: 'orders', label: tr("הזמנות"), icon: ShoppingCart },
        { id: 'customers', label: tr("לקוחות"), icon: Users },
        { id: 'reports', label: tr("דוחות"), icon: FileText },
        { id: 'integrations', label: tr("אינטגרציות"), icon: PlugZap },
        { id: 'team', label: tr("עובדים"), icon: UserCog },
    ];
    const [tab, setTab] = useState(() => {
        const q = new URLSearchParams(window.location.search).get('tab');
        return MANAGEMENT_TABS.some(t => t.id === q) ? q : 'settings';
    });
    const changeTab = (id) => {
        setTab(id);
        const url = new URL(window.location.href);
        if (id === 'settings') url.searchParams.delete('tab'); else url.searchParams.set('tab', id);
        window.history.replaceState(window.history.state, '', url.toString());
    };

    const [googleStatus, setGoogleStatus] = useState('loading'); // loading, connected, disconnected
    const [geminiKey, setGeminiKey] = useState(''); // For new input only
    const [grokKey, setGrokKey] = useState(''); // For new input only
    const [hasGeminiKey, setHasGeminiKey] = useState(false); // Indicates if key exists (secure)
    const [hasGrokKey, setHasGrokKey] = useState(false); // Indicates if key exists (secure)
    const [isSavingGemini, setIsSavingGemini] = useState(false);
    const [isSavingGrok, setIsSavingGrok] = useState(false);
    const [folderId, setFolderId] = useState(null);
    const [currentLanguage, setCurrentLanguage] = useState(getLang());

    useEffect(() => {
        const fetchData = async () => {
            if (!currentUser?.business_id) return;

            // Fetch Google connection status
            // Note: We only check IF keys exist, not the actual values (security!)
            try {
                // 🔒 REFACTORED: Check Google status from businesses + key existence from business_secrets
                const { data: bizData, error: bizError } = await supabase
                    .from('businesses')
                    .select('is_google_connected, language')
                    .eq('id', currentUser.business_id)
                    .single();

                if (bizError) throw bizError;
                setGoogleStatus(bizData?.is_google_connected ? 'connected' : 'disconnected');

                // Interface language is per device (localStorage), see LanguageSwitcher

                // Check key existence from business_secrets (RLS-protected)
                const { data: secretsData } = await supabase
                    .from('business_secrets')
                    .select('gemini_api_key, grok_api_key')
                    .eq('business_id', currentUser.business_id)
                    .single();

                // Only set boolean flags - don't expose actual keys to browser!
                setHasGeminiKey(!!secretsData?.gemini_api_key);
                setHasGrokKey(!!secretsData?.grok_api_key);
            } catch (err) {
                console.error('Error fetching settings:', err);
                setGoogleStatus('disconnected');
            }
        };

        fetchData();
    }, [currentUser?.business_id]);

    const handleSaveGemini = async () => {
        if (!currentUser?.business_id || !geminiKey) return;
        setIsSavingGemini(true);
        try {
            // 🔒 REFACTORED: Save to business_secrets via RPC
            const { error } = await supabase.rpc('upsert_business_secret', {
                p_business_id: currentUser.business_id,
                p_field: 'gemini_api_key',
                p_value: geminiKey
            });

            if (error) throw error;
            alert(t('geminiSaveSuccess'));
            setHasGeminiKey(true);
            setGeminiKey(''); // Clear input - don't keep key in browser memory!
        } catch (err) {
            console.error('Error saving Gemini key:', err);
            alert(t('saveError'));
        } finally {
            setIsSavingGemini(false);
        }
    };

    const handleSaveGrok = async () => {
        if (!currentUser?.business_id || !grokKey) return;
        setIsSavingGrok(true);
        try {
            // 🔒 REFACTORED: Save to business_secrets via RPC
            const { error } = await supabase.rpc('upsert_business_secret', {
                p_business_id: currentUser.business_id,
                p_field: 'grok_api_key',
                p_value: grokKey
            });

            if (error) throw error;
            alert(t('grokSaveSuccess'));
            setHasGrokKey(true);
            setGrokKey(''); // Clear input - don't keep key in browser memory!
        } catch (err) {
            console.error('Error saving Grok key:', err);
            alert(t('saveError'));
        } finally {
            setIsSavingGrok(false);
        }
    };

    // Interface language is a per-device preference (localStorage), not a business setting.
    const handleLanguageChange = (language) => {
        setCurrentLanguage(language);
        setLang(language);
    };

    return (
        <div className="min-h-screen bg-[#F8FAFC] p-6 font-heebo" dir={uiDir()}>
            <div className={`${tab === 'settings' ? 'max-w-4xl' : 'max-w-7xl'} mx-auto space-y-8`}>

                {/* Header with Back Button */}
                <div className="flex items-center justify-between mb-8">
                    <div className="flex items-center gap-4">
                        <button
                            onClick={() => navigate('/mode-selection')}
                            className="p-2 hover:bg-slate-100 rounded-full text-slate-700 transition-colors"
                        >
                            <ArrowRight size={24} />
                        </button>
                        <div>
                            <h1 className="text-3xl font-black text-slate-900 mb-1">{t('title')}</h1>
                            <p className="text-slate-400 text-lg">{t('subtitle')}</p>
                        </div>
                    </div>

                    {/* Language Selection Dropdown */}
                    <div className="flex items-center gap-2">
                        <label className="text-slate-700 text-sm">{t('language')}:</label>
                        <select
                            value={currentLanguage}
                            onChange={(e) => handleLanguageChange(e.target.value)}
                            className="bg-white border border-slate-200 text-slate-900 px-3 py-1 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                        >
                            {LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
                        </select>
                    </div>
                </div>

                {/* Management tabs */}
                <div className="flex flex-wrap gap-2 bg-white rounded-2xl border border-slate-200 p-1.5" role="tablist" data-testid="management-tabs">
                    {MANAGEMENT_TABS.map(({ id, label, icon: Icon }) => (
                        <button key={id} role="tab" aria-selected={tab === id} onClick={() => changeTab(id)}
                            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-colors ${tab === id ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'}`}>
                            <Icon size={16} /> {label}
                        </button>
                    ))}
                </div>

                {tab === 'orders' && <div className="h-[calc(100vh-220px)] min-h-[520px] flex flex-col rounded-2xl overflow-hidden border border-slate-200 bg-slate-50"><SalesDashboard /></div>}
                {tab === 'reports' && <div className="rounded-2xl overflow-hidden border border-slate-200 bg-slate-50"><WeeklyReport initialWeekOffset={-1} /></div>}
                {tab === 'team' && <div className="rounded-2xl overflow-hidden border border-slate-200 bg-slate-50"><EmployeeManager /></div>}
                {tab === 'customers' && <CustomersManager />}
                {tab === 'integrations' && (
                  <div className="rounded-2xl bg-white border border-slate-200/90 shadow-facelift p-5" data-testid="settings-integrations-tab">
                    <IntegrationsPanel usageSlot={<MediaUsagePanel />} />
                  </div>
                )}

                {tab === 'settings' && (<>
                {/* Unified API Key Management */}
                <ApiValidationSettings />

                {/* Security and Face Recognition Settings */}
                <SecuritySettings businessId={currentUser?.business_id} />

                {/* Unified Integrations Section (includes WhatsApp, SMS, Social, Reviews, Cloud Media) */}
                <section className="rounded-2xl bg-white border border-slate-200/90 shadow-facelift p-5" data-testid="settings-integrations-section">
                  <IntegrationsPanel usageSlot={<MediaUsagePanel />} />
                </section>

                {/* Google Integration Card */}
                <motion.div>
                    {/* ... existing card content ... */}
                </motion.div>

                {/* Accountant Access - Only show if connected */}
                {googleStatus === 'connected' && (
                    <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.1 }}
                    >
                        <AccountantAccess />
                    </motion.div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Onboarding Wizard Entry */}
                    <div
                        onClick={() => navigate('/onboarding')}
                        className="bg-orange-50 rounded-xl border border-orange-200 p-6 flex items-center justify-between cursor-pointer hover:scale-[1.02] transition-transform group"
                    >
                        <div className="flex items-center gap-4">
                            <div className="p-3 bg-orange-100 text-orange-600 rounded-lg group-hover:bg-orange-500 group-hover:text-white transition-colors">
                                <Sparkles size={24} />
                            </div>
                            <div>
                                <h3 className="text-slate-900 font-bold text-lg">Magic Menu Wizard</h3>
                                <p className="text-slate-500 text-sm">Launch AI Onboarding</p>
                            </div>
                        </div>
                        <ArrowRight className="text-orange-500 group-hover:translate-x-1 transition-transform" />
                    </div>

                    <div className="bg-white rounded-xl border border-slate-200 p-6 flex items-center justify-between opacity-40 grayscale pointer-events-none">
                        <span className="text-slate-800 font-medium">Wolt Integration</span>
                        <span className="text-xs bg-slate-100 text-slate-600 px-2 py-1 rounded">{t('comingSoon')}</span>
                    </div>
                </div>
                </>)}

            </div>
        </div>
    );
};

export default OwnerSettings;
