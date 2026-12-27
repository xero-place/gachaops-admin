import {
  BookOpen, ChartColumn, ChartLine, CalendarClock, Clapperboard, CreditCard, Download, Ellipsis, House, Layers,
  LifeBuoy, Link2, Map as MapIcon, Menu, MonitorSmartphone, ScrollText, Settings, Stamp, Store, Users, Wifi,
  type LucideIcon,
} from 'lucide-react';

/** メニューの絵。キーは nav-config の href */
export const NAV_ICONS: Record<string, LucideIcon> = {
  '/': House,
  '/customers': Users,
  '/devices': MonitorSmartphone,
  '/device-groups': Layers,
  '/rallies': Stamp,
  '/sales-events': ChartColumn,
  '/orders': CreditCard,
  '/programs': Clapperboard,
  '/apk': Download,
  '/settings': Settings,
  '/help': LifeBuoy,
  '/dashboard': ChartLine,
  '/devices/map': MapIcon,
  '/plan-schedules': CalendarClock,
  '/live': Link2,
  '/stores': Store,
  '/audit-logs': ScrollText,
  '/ws-console': Wifi,
};

export { BookOpen as ManualIcon, Ellipsis as MoreIcon, Menu as MenuIcon };
