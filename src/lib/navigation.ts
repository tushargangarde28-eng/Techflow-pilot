import {
  BarChart3,
  ClipboardList,
  Grid2X2,
  LayoutDashboard,
  Package,
  ReceiptText,
  Settings,
  ShieldCheck,
  Users,
  UtensilsCrossed,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { PermissionKey } from '@/types/pos';

export interface NavItem {
  label: string;
  mobileLabel?: string;
  to: string;
  icon: LucideIcon;
  requiredPermission?: PermissionKey;
  phaseBadge?: string;
}

export const PRIMARY_NAV_ITEMS: NavItem[] = [
  {
    label: 'Dashboard',
    mobileLabel: 'Home',
    to: '/',
    icon: LayoutDashboard,
  },
  {
    label: 'Tables',
    mobileLabel: 'Tables',
    to: '/tables',
    icon: Grid2X2,
    requiredPermission: 'tables.view',
  },
  {
    label: 'POS Billing',
    mobileLabel: 'Billing',
    to: '/billing',
    icon: ReceiptText,
    requiredPermission: 'billing.view',
  },
  {
    label: 'Orders',
    to: '/orders',
    icon: ClipboardList,
    requiredPermission: 'billing.view',
  },
  {
    label: 'Menu',
    to: '/menu',
    icon: UtensilsCrossed,
    requiredPermission: 'menu.view',
  },
  {
    label: 'Inventory',
    to: '/inventory',
    icon: Package,
    requiredPermission: 'inventory.view',
  },
  {
    label: 'Expenses',
    to: '/expenses',
    icon: Wallet,
    requiredPermission: 'expenses.view',
  },
  {
    label: 'Reports',
    mobileLabel: 'Reports',
    to: '/reports',
    icon: BarChart3,
    requiredPermission: 'reports.view_operational',
  },
  {
    label: 'Customers',
    to: '/customers',
    icon: Users,
    requiredPermission: 'customers.manage',
  },
  {
    label: 'Audit History',
    to: '/audit',
    icon: ShieldCheck,
    requiredPermission: 'audit.view',
  },
  {
    label: 'Settings & Staff',
    to: '/settings',
    icon: Settings,
    requiredPermission: 'settings.manage',
  },
];

// Mobile bottom tabs strictly follow Section 13: Home, Tables, Billing, Reports, More
export const MOBILE_BOTTOM_ROUTES = ['/', '/tables', '/billing', '/reports'] as const;
