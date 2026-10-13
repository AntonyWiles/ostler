import { createElement, type ReactElement } from 'react'
import type { LucideIcon, LucideProps } from 'lucide-react'
import './icons.css'

/**
 * The one import point for icons (D9: lucide-react only). Add an icon here
 * before using it, so the set the app uses stays visible in one place.
 */
export {
  Menu as AppMenu,
  BookOpen,
  Bug,
  CircleHelp,
  Gift,
  Keyboard,
  Code,
  Globe,
  Share2,
  LayoutTemplate,
  Download,
  FileDown,
  FileInput,
  FileSpreadsheet,
  FolderOutput,
  Printer,
  Megaphone,
  PenLine,
  Rocket,
  ArrowDownToLine,
  Bell,
  CheckCheck,
  Mail,
  MailOpen,
  ArrowLeft,
  ArrowRight,
  ArrowUpToLine,
  File,
  FileCode,
  FolderOpen,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  GripVertical,
  HardDrive,
  Hourglass,
  Image,
  MessageSquare,
  Repeat,
  ShieldAlert,
  SquareTerminal,
  Upload,
  User,
  Wrench,
  Bookmark,
  ChevronUp,
  Clock,
  Link2,
  List,
  ListChecks,
  ListTodo,
  ListTree,
  PanelRightOpen,
  Paperclip,
  SlidersHorizontal,
  Tag,
  Archive,
  ArrowDown,
  ArrowUp,
  Ban,
  Gauge,
  Bot,
  CalendarDays,
  CalendarX2,
  ChartGantt,
  Table2,
  BarChart3,
  TrendingUp,
  Check,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleDot,
  Columns3,
  Columns3Cog,
  Copy,
  Ellipsis,
  ExternalLink,
  Eye,
  ListFilter,
  Layers,
  FileDiff,
  FileText,
  Flag,
  Folder,
  FolderCode,
  FolderKanban,
  GitBranch,
  Hexagon,
  House,
  Inbox,
  Info,
  LayoutDashboard,
  Library,
  Milestone,
  Minus,
  OctagonX,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  IterationCw,
  Pencil,
  Play,
  Square,
  Timer,
  UsersRound,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  ScrollText,
  Search,
  Settings,
  Sparkles,
  SquareKanban,
  Target,
  Trash2,
  TriangleAlert,
  Undo2,
  X
} from 'lucide-react'
export type { LucideIcon } from 'lucide-react'

export interface IconProps extends Omit<LucideProps, 'ref' | 'size'> {
  icon: LucideIcon
  /** 'md' (16 px, beside text) or 'lg' (20 px, icon-only buttons and empty states). */
  size?: 'md' | 'lg'
  /** Names a meaningful icon for assistive tech; without it the icon is decorative. */
  label?: string
}

/**
 * An icon at the design-system size and stroke. Size comes from the
 * --icon-size tokens (icons.css), so density applies; colour is currentColor.
 */
export function Icon({ icon, size = 'md', label, className, ...rest }: IconProps): ReactElement {
  return createElement(icon, {
    ...rest,
    strokeWidth: 1.75,
    absoluteStrokeWidth: false,
    className: ['nexus-icon', size === 'lg' ? 'nexus-icon--lg' : '', className ?? '']
      .filter(Boolean)
      .join(' '),
    focusable: 'false',
    ...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })
  })
}
