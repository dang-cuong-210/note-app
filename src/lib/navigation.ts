import type { LucideIcon } from 'lucide-react';

export type ViewType =
  | { kind: 'home' }
  | { kind: 'all' }
  | { kind: 'recent' }
  | { kind: 'pinned' }
  | { kind: 'archived' }
  | { kind: 'trash' }
  | { kind: 'settings' }
  | { kind: 'habits' }
  | { kind: 'planner' }
  | { kind: 'folder'; id: string }
  | { kind: 'tag'; name: string };

export interface NavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  view: ViewType;
  count?: number;
}
