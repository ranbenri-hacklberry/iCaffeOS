import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Monitor, ChefHat, BarChart3, Package, Palette, Coffee, List,
  Truck, Settings, LayoutGrid,
  CheckCircle, Square, Eye, Save, Loader2, Music
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { tr, trJsx } from '@/lib/i18n/tr';
import { selectedAppsForEditor, visibleAppsForSave } from '@/lib/appVisibility';

// Define all available apps with their metadata
const AVAILABLE_APPS = [
  {
    id: 'manager',
    name: 'פרסום לרשתות',
    description: tr("פייסבוק ואינסטגרם 📣"),
    icon: BarChart3,
    color: 'purple',
    minAccessLevel: null // Available to all
  },
  {
    id: 'kiosk',
    name: 'עמדת קופה',
    description: tr("הקלדת הזמנות ומכירה"),
    icon: Monitor,
    color: 'orange',
    minAccessLevel: null
  },
  {
    id: 'music',
    name: 'מוזיקה',
    description: tr("RanTunes — ניהול אווירה ופלייליסטים"),
    icon: Music,
    color: 'purple',
    minAccessLevel: null
  },
  {
    id: 'kds',
    name: 'סרטונים (KDS)',
    description: tr("ניהול ההזמנות ומשימות"),
    icon: Coffee,
    color: 'teal',
    minAccessLevel: null
  },
  {
    id: 'prep',
    name: 'הכנות ומשימות',
    description: tr("פתיחה, סגירה ומשימות יום"),
    icon: ChefHat,
    color: 'green',
    minAccessLevel: null
  },
  {
    id: 'inventory',
    name: 'ניהול מלאי',
    description: tr("ספירות מלאי וקבלת סחורה"),
    icon: Package,
    color: 'indigo',
    minAccessLevel: null
  },
  {
    id: 'menu-editor',
    name: 'עריכת תפריט',
    description: tr("עדכון פריטים, מחירים ותמונות"),
    icon: Palette,
    color: 'rose',
    minAccessLevel: null
  },
  {
    id: 'chef-panel',
    name: 'פאנל שף',
    description: tr("עץ מוצר, כמויות והמחשה"),
    icon: ChefHat,
    color: 'amber',
    minAccessLevel: 'Manager'
  },
  {
    id: 'mobile-kds',
    name: 'תכנון וייצור',
    description: tr("פתיחה, סגירה ומשימות יום"),
    icon: List,
    color: 'cyan',
    minAccessLevel: null
  },
  {
    id: 'kanban',
    name: 'קנבן הזמנות',
    description: tr("ניהול הזמנות ומשלוחים"),
    icon: LayoutGrid,
    color: 'emerald',
    minAccessLevel: null
  },
  {
    id: 'driver',
    name: 'סרטונים',
    description: tr("ניהול משלוחים"),
    icon: Truck,
    color: 'blue',
    minAccessLevel: 'driver'
  },
  {
    id: 'owner-settings',
    name: 'הגדרות',
    description: tr("ניהול עובדים וחנות"),
    icon: Settings,
    color: 'amber',
    minAccessLevel: 'owner'
  }
];

const COLOR_CLASSES = {
  purple: 'bg-orange-50 text-orange-600 border-orange-200',
  orange: 'bg-orange-50 text-orange-600 border-orange-200',
  teal: 'bg-teal-50 text-teal-600 border-teal-200',
  green: 'bg-green-50 text-green-600 border-green-200',
  indigo: 'bg-orange-50 text-orange-600 border-orange-200',
  rose: 'bg-rose-50 text-rose-600 border-rose-200',
  cyan: 'bg-cyan-50 text-cyan-600 border-cyan-200',
  emerald: 'bg-emerald-50 text-emerald-600 border-emerald-200',
  blue: 'bg-blue-50 text-blue-600 border-blue-200',
  amber: 'bg-amber-50 text-amber-600 border-amber-200'
};

interface AppVisibilitySettingsProps {
  userId: string;
  userAccessLevel: string;
  isDriver?: boolean;
  isSuperAdmin?: boolean;
}

const AppVisibilitySettings: React.FC<AppVisibilitySettingsProps> = ({
  userId,
  userAccessLevel,
  isDriver = false,
  isSuperAdmin = false
}) => {
  const { currentUser, login } = useAuth();
  const [selectedApps, setSelectedApps] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');

  // Get apps available to this user based on permissions
  const availableApps = AVAILABLE_APPS.filter(app => {
    if (!app.minAccessLevel) return true; // Available to all

    const accessLevel = (userAccessLevel || '').toLowerCase();

    if (isSuperAdmin) return true; // Super admin sees all

    if (app.minAccessLevel === 'driver' && isDriver) return true;

    if (app.minAccessLevel === 'owner') {
      return accessLevel === 'owner' || accessLevel === 'admin' || accessLevel === 'manager';
    }

    return false;
  });

  useEffect(() => {
    loadUserPreferences();
  }, [userId]);

  const loadUserPreferences = async () => {
    try {
      const { data, error } = await supabase
        .from('employees')
        .select('visible_apps')
        .eq('id', userId)
        .single();

      if (error) throw error;

      setSelectedApps(selectedAppsForEditor(data?.visible_apps, availableApps.map(app => app.id)));
    } catch (err) {
      console.error('Error loading app preferences:', err);
      // Default: all available apps
      setSelectedApps(availableApps.map(app => app.id));
    } finally {
      setIsLoading(false);
    }
  };

  const toggleApp = (appId: string) => {
    setSelectedApps(prev =>
      prev.includes(appId)
        ? prev.filter(id => id !== appId)
        : [...prev, appId]
    );
  };

  const selectAll = () => {
    setSelectedApps(availableApps.map(app => app.id));
  };

  const deselectAll = () => {
    setSelectedApps([]);
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const toSave = visibleAppsForSave(selectedApps, availableApps.map(app => app.id));
      const { error } = await supabase
        .from('employees')
        .update({ visible_apps: toSave })
        .eq('id', userId);

      if (error) throw error;

      if (currentUser && currentUser.id === userId) {
        await login({ ...currentUser, visible_apps: toSave });
      }

      setSuccessMessage(tr("העדפות האפליקציות נשמרו בהצלחה! ✅"));
      setTimeout(() => setSuccessMessage(''), 3000);
    } catch (err) {
      console.error('Error saving app preferences:', err);
      alert(tr("שגיאה בשמירת ההעדפות"));
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-8">
        <Loader2 className="w-8 h-8 text-orange-600 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header with bulk actions */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-black text-slate-900 mb-1">{tr("אפליקציות במסך הראשי")}</h3>
          <p className="text-sm text-slate-600 font-medium">
            {tr("בחר אילו אפליקציות יופיעו לך במסך הבחירה")}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={selectAll}
            className="px-3 py-1.5 text-xs font-bold text-orange-600 hover:bg-orange-50 rounded-lg transition-colors"
          >
            {tr("בחר הכל")}
          </button>
          <button
            onClick={deselectAll}
            className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 rounded-lg transition-colors"
          >
            {tr("בטל הכל")}
          </button>
        </div>
      </div>

      {/* Apps grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {availableApps.map(app => {
          const Icon = app.icon;
          const isSelected = selectedApps.includes(app.id);
          const colorClass = COLOR_CLASSES[app.color as keyof typeof COLOR_CLASSES];

          return (
            <motion.button
              key={app.id}
              onClick={() => toggleApp(app.id)}
              className={`relative p-4 rounded-xl border-2 transition-all text-right ${isSelected
                ? 'border-orange-500 bg-orange-50 shadow-md'
                : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
            >
              <div className="flex items-start gap-3">
                {/* App Icon */}
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center border ${colorClass}`}>
                  <Icon size={20} strokeWidth={2.5} />
                </div>

                {/* App Info */}
                <div className="flex-1 min-w-0">
                  <h4 className="text-sm font-black text-slate-900 mb-0.5 truncate">
                    {tr(app.name)}
                  </h4>
                  <p className="text-xs text-slate-600 font-medium truncate">
                    {tr(app.description)}
                  </p>
                </div>

                {/* Selection Indicator */}
                <div className="flex-shrink-0">
                  {isSelected ? (
                    <CheckCircle className="w-5 h-5 text-orange-600" fill="currentColor" />
                  ) : (
                    <Square className="w-5 h-5 text-slate-300" />
                  )}
                </div>
              </div>
            </motion.button>
          );
        })}
      </div>

      {/* Info text */}
      <div className="flex items-start gap-2 p-3 bg-blue-50 border border-blue-200 rounded-lg">
        <Eye className="w-4 h-4 text-blue-600 mt-0.5 flex-shrink-0" />
        <p className="text-xs text-blue-800 font-medium leading-relaxed">{trJsx("{0} בחר רק את האפליקציות שבהן אתה משתמש באופן קבוע. האפליקציות שלא נבחרו לא יופיעו במסך הראשי, אבל תמיד תוכל להחזיר אותן מכאן.", <span className="font-bold">{tr("טיפ:")}</span>)}</p>
      </div>

      {/* Success Message */}
      {successMessage && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-3 bg-green-50 border border-green-200 rounded-lg flex items-center gap-2"
        >
          <CheckCircle className="w-5 h-5 text-green-600" />
          <p className="text-sm text-green-800 font-bold">{tr(successMessage)}</p>
        </motion.div>
      )}

      {/* Save Button */}
      <button
        onClick={handleSave}
        disabled={isSaving}
        className="w-full py-3 bg-orange-600 hover:bg-orange-700 text-white font-bold rounded-xl transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {isSaving ? (
          <>
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>{tr("שומר...")}</span>
          </>
        ) : (
          <>
            <Save className="w-5 h-5" />
            <span>{tr("שמור העדפות")}</span>
          </>
        )}
      </button>
    </div>
  );
};

export default AppVisibilitySettings;
