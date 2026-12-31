import React, { useState, useEffect } from 'react';
import { flushSync } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Database, 
  Settings, 
  Search, 
  Plus, 
  ExternalLink, 
  AlertTriangle, 
  Sparkles, 
  HelpCircle, 
  RefreshCw,
  Check,
  ChevronRight,
  Code,
  GraduationCap,
  Globe,
  Tag,
  GripVertical,
  Sun,
  Moon,
  Upload,
  Image as ImageIcon,
  Lock,
  Unlock,
  KeyRound,
  ShieldCheck,
  Copy,
  Trash2,
  ArrowUp,
  Users,
  Pin,
  Eye,
  EyeOff
} from 'lucide-react';

import { 
  VibeApp, 
  PortalConfig, 
  PortalData, 
  CategoryTab, 
  GET_THEME_CLASSES, 
  DEFAULT_THEMES, 
  INITIAL_DATA,
  appInCategory,
  comparePinnedThenOrder
} from './types';
import { 
  fetchPortalData, 
  savePortalData, 
  subscribeToPortalData,
  isSupabaseConfigured,
  getStoredAdminPassword,
  clearStoredAdminPassword,
  getAdminExpiresAt,
  safeSaveToLocalStorage,
  fetchPrivateApps,
  withoutPrivate,
  markAppRemoved,
  PRIVATE_SQL_NEEDED,
  SQL_CREATION_SCRIPT,
  VisitorStats,
  recordAndFetchVisitorStats,
  fetchVisitorStatsOnly,
  VISITOR_COUNTER_SQL_SCRIPT
} from './lib/supabase';
import { compressImageFile, purgeLargeThumbnails, uploadThumbnailFile, findSiteIcon } from './lib/imageUtils';
import SettingsPanel from './components/SettingsPanel';
import OrderBadge from './components/OrderBadge';
import { useClickCounts } from './lib/clicks';
import SupabaseGuide from './components/SupabaseGuide';
import DynamicIcon from './components/DynamicIcon';
import Hero from './components/Hero';
import { PortalSkeleton, still } from './components/Fx';
import { matchesChosungOrText } from './lib/chosung';
import AdminPasswordModal from './components/AdminPasswordModal';
import MemoModal, { shouldOpenMemo } from './components/MemoModal';

// 지난번에 이 기기에서 보던 밝기 (불러오는 동안 화면이 번쩍이지 않게)
const readCachedMode = () => {
  try { return JSON.parse(localStorage.getItem('vibe_portal_local_data') || '{}')?.config?.mode || 'light'; } catch { return 'light'; }
};

export default function App() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PortalData>(INITIAL_DATA);
  const [activeTab, setActiveTab] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  // 아래로 내려가면 '맨 위로' 버튼 보이기
  const [showScrollTop, setShowScrollTop] = useState(false);
  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 400);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Manual & Real-time Sync UI States
  const [isManualSyncing, setIsManualSyncing] = useState(false);
  const [syncCompletedRecently, setSyncCompletedRecently] = useState(false);
  const [syncToastMessage, setSyncToastMessage] = useState<string | null>(null);
  const [toastUndo, setToastUndo] = useState<{ message: string; undo: () => void } | null>(null);

  // 알림은 6초 뒤 저절로 사라짐
  useEffect(() => {
    if (!syncToastMessage) return;
    const t = window.setTimeout(() => setSyncToastMessage(null), 6000);
    return () => window.clearTimeout(t);
  }, [syncToastMessage, toastUndo]);
  const [copiedSqlInBanner, setCopiedSqlInBanner] = useState(false);

  // 오늘 방문자 · 누적 방문자 집계 상태
  const [visitorStats, setVisitorStats] = useState<VisitorStats | null>(null);
  const [copiedVisitorSqlInBanner, setCopiedVisitorSqlInBanner] = useState(false);

  const handleCopySqlFromBanner = async () => {
    try {
      await navigator.clipboard.writeText(SQL_CREATION_SCRIPT);
      setCopiedSqlInBanner(true);
      setSyncToastMessage('📋 SQL 스크립트가 클립보드에 복사되었습니다! Supabase SQL Editor에 붙여넣고 Run을 눌러주세요.');
      setTimeout(() => setCopiedSqlInBanner(false), 3000);
    } catch {
      setShowGuide(true);
    }
  };

  // 방문자 집계 전용 SQL(001_create_visitor_counter.sql) 원클릭 복사 핸들러
  const handleCopyVisitorSqlFromBanner = async () => {
    try {
      await navigator.clipboard.writeText(VISITOR_COUNTER_SQL_SCRIPT.trim());
      setCopiedVisitorSqlInBanner(true);
      setSyncToastMessage('📋 방문자 카운터 SQL이 복사되었습니다! Supabase SQL Editor에 붙여넣고 Run을 눌러주세요.');
      setTimeout(() => setCopiedVisitorSqlInBanner(false), 3000);
    } catch {
      setShowGuide(true);
    }
  };
  
  // Admin Authentication State
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState<boolean>(() => {
    try {
      return !!getStoredAdminPassword();
    } catch {
      return false;
    }
  });

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordModalTitle, setPasswordModalTitle] = useState<string>('관리자 인증이 필요합니다');
  const [passwordModalDesc, setPasswordModalDesc] = useState<string>('포털 설정 및 웹앱 관리를 위해 관리자 비밀번호를 입력해 주세요.');
  const [pendingAdminAction, setPendingAdminAction] = useState<(() => void) | null>(null);

  // 창고(Supabase)에 연결돼 있으면 항상 잠금 (저장은 창고가 비밀번호를 확인)
  const isAdminLocked = isSupabaseConfigured() || data.config.lockAdmin !== false;

  // Helper to guard admin actions
  const requireAdmin = (action: () => void, title?: string, desc?: string) => {
    // 잠금을 끈 경우는 창고 연결이 없는 로컬 모드에서만 바로 통과
    if (!isAdminLocked) {
      action();
      return;
    }

    if (isAdminAuthenticated && getStoredAdminPassword()) {
      action();
    } else {
      if (title) setPasswordModalTitle(title);
      if (desc) setPasswordModalDesc(desc);
      setPendingAdminAction(() => action);
      setShowPasswordModal(true);
    }
  };

  const handleAdminAuthSuccess = async () => {
    setIsAdminAuthenticated(true);
    setShowPasswordModal(false);
    // 비공개 링크까지 받은 다음에 하려던 일을 이어서 함
    const fresh = await fetchPortalData();
    if (!fresh.error) flushSync(() => setData(fresh.data));
    if (pendingAdminAction) {
      pendingAdminAction();
      setPendingAdminAction(null);
    }
  };

  const handleAdminLock = () => {
    setIsAdminAuthenticated(false);
    clearStoredAdminPassword();
    if (isSupabaseConfigured()) setData(withoutPrivate);
    setShowSettings(false);
  };

  // 로그인하고 30분이 지나면 저절로 잠금 (잠그는 걸 깜빡해도 안전하게)
  useEffect(() => {
    if (!isAdminAuthenticated) return;
    const lockNowIfExpired = () => {
      if (!getStoredAdminPassword()) {
        handleAdminLock();
        setSyncToastMessage('🔒 로그인한 지 30분이 지나 관리자 모드를 잠갔어요.');
        return true;
      }
      return false;
    };
    if (lockNowIfExpired()) return;
    const timer = setTimeout(lockNowIfExpired, Math.max(getAdminExpiresAt() - Date.now(), 0) + 500);
    // 다른 탭에 있다가 돌아왔을 때도 바로 확인
    document.addEventListener('visibilitychange', lockNowIfExpired);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', lockNowIfExpired);
    };
  }, [isAdminAuthenticated]);

  // Modals & Panels
  const [showSettings, setShowSettings] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<'general' | 'apps'>('general');
  const [settingsEditingAppId, setSettingsEditingAppId] = useState<string | null>(null);
  const [settingsInitialCategory, setSettingsInitialCategory] = useState<string | null>(null);

  const handleQuickAddApp = (categoryId?: string) => {
    const defaultCategories: CategoryTab[] = [
      { id: 'school', name: data.config.schoolCategoryName || '학교 프로젝트', icon: 'GraduationCap' },
      { id: 'personal', name: data.config.personalCategoryName || '개인 프로젝트', icon: 'Globe' }
    ];
    const categoriesList = data.config.categories && data.config.categories.length > 0 ? data.config.categories : defaultCategories;
    const targetCategory = categoryId && categoryId !== 'all'
      ? categoryId
      : (activeTab !== 'all' ? activeTab : (categoriesList[0]?.id || 'school'));

    requireAdmin(() => {
      setSettingsInitialTab('apps');
      setSettingsEditingAppId(null);
      setSettingsInitialCategory(targetCategory);
      setShowSettings(true);
    }, '새 웹앱 등록', '새로운 웹앱을 등록하려면 관리자 비밀번호를 입력해 주세요.');
  };

  const handleOpenAppEdit = (appId: string) => {
    requireAdmin(() => {
      setSettingsInitialTab('apps');
      setSettingsEditingAppId(appId);
      setSettingsInitialCategory(null);
      setShowSettings(true);
    }, '웹앱 세부사항 수정', '이 웹앱의 정보 및 링크를 수정하려면 관리자 비밀번호를 입력해 주세요.');
  };

  const heroToolBtn = 'h-11 min-w-11 px-3 rounded-full flex items-center justify-center gap-1.5 text-sm font-bold cursor-pointer transition-colors';
  const tabStripRef = React.useRef<HTMLDivElement>(null);

  // 화면을 내려 초록 칸의 찾기 칸이 안 보이면, 따라오는 분류 줄에 찾기 칸을 하나 더 보여 준다
  const [barStuck, setBarStuck] = useState(false);
  const [barFocused, setBarFocused] = useState(false);
  const [searchFloor, setSearchFloor] = useState(0);
  useEffect(() => {
    const check = () => {
      const marker = document.getElementById('category-tabs-section');
      setBarStuck(!!marker && marker.getBoundingClientRect().top < 8);
    };
    check();
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => {
      window.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
    };
  }, [loading]);

  // 분류를 고르면, 이미 아래로 내려온 상태일 때 목록 처음으로 올려 준다
  const selectTab = (tabId: string) => {
    setActiveTab(tabId);
    const marker = document.getElementById('category-tabs-section');
    if (marker && marker.getBoundingClientRect().top < 0) {
      marker.scrollIntoView({ behavior: 'auto', block: 'start' });
    }
  };

  // 좁은 화면에서 고른 분류가 줄 밖에 있으면 보이도록 옆으로 밀어 준다
  useEffect(() => {
    const strip = tabStripRef.current;
    const tab = strip?.querySelector<HTMLElement>(`[data-tab="${activeTab}"]`);
    if (!strip || !tab) return;
    strip.scrollTo({ left: tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2, behavior: 'smooth' });
  }, [activeTab]);

  // 되돌리기를 할 때 늘 가장 최근 자료에서 시작하도록 기억해 둠
  const dataRef = React.useRef(data);
  dataRef.current = data;

  const persistApps = async (newApps: VibeApp[]) => {
    const newData: PortalData = { ...dataRef.current, apps: newApps };
    setData(newData);
    setSyncStatus('syncing');
    try {
      const result = await savePortalData(newData);
      if (result.success) {
        setSyncStatus('synced');
        return true;
      }
      setSyncStatus('error');
      setSyncError(result.error);
    } catch (err: any) {
      setSyncStatus('error');
      setSyncError(err.message || '저장 오류');
    }
    return false;
  };

  // 저장된 뒤 '되돌리기'가 달린 알림을 띄움
  const sayWithUndo = (message: string, undo: () => void) => {
    setToastUndo({ message, undo });
    setSyncToastMessage(message);
  };

  // 맨 위에 고정 / 고정 풀기
  const handleTogglePin = (appId: string) => {
    requireAdmin(async () => {
      const app = dataRef.current.apps.find(a => a.id === appId);
      if (!app) return;
      const setPinned = (pinned: boolean) =>
        persistApps(dataRef.current.apps.map(a => (a.id === appId ? { ...a, pinned } : a)));
      const before = !!app.pinned;
      if (await setPinned(!before)) {
        sayWithUndo(`${before ? '고정을 풀었어요' : '맨 위에 고정했어요'}: ${app.title}`, () => setPinned(before));
      }
    }, '맨 위에 고정', '웹앱을 맨 위에 고정하거나 풀려면 관리자 비밀번호를 입력해 주세요.');
  };

  // 공개 · 비공개 바꾸기 (관리자로 들어왔을 때만 단추가 보임)
  const handleTogglePrivate = async (app: VibeApp) => {
    if (isSupabaseConfigured() && (await fetchPrivateApps()) === null) {
      setSyncToastMessage('⚠️ ' + PRIVATE_SQL_NEEDED);
      return;
    }
    const setPrivate = (value: boolean) =>
      persistApps(dataRef.current.apps.map(a => (a.id === app.id ? { ...a, private: value } : a)));
    const before = !!app.private;
    if (await setPrivate(!before)) {
      sayWithUndo(`${before ? '모두에게 공개했어요' : '나만 보이게 했어요'}: ${app.title}`, () => setPrivate(before));
    } else {
      setSyncToastMessage('⚠️ 저장하지 못했어요. 다시 해 주세요.');
      const fresh = await fetchPortalData();
      if (!fresh.error) setData(fresh.data);
    }
  };

  const renderPrivateButton = (app: VibeApp, sizeClass: string, iconClass: string) => {
    if (isAdminLocked && !isAdminAuthenticated) return null;
    const label = app.private ? '비공개 (누르면 모두에게 공개)' : '공개 (누르면 나만 보기)';
    const Icon = app.private ? EyeOff : Eye;
    return (
      <button
        type="button"
        title={label}
        aria-label={label}
        aria-pressed={!!app.private}
        onClick={(e) => {
          e.stopPropagation();
          handleTogglePrivate(app);
        }}
        className={`${sizeClass} transition-colors cursor-pointer ${
          app.private ? 'bg-rose-600 text-white hover:bg-rose-500' : 'text-neutral-400 hover:text-rose-500 hover:bg-rose-500/20'
        }`}
      >
        <Icon className={iconClass} />
      </button>
    );
  };

  const privateTag = (app: VibeApp) =>
    app.private ? (
      <span className="inline-block align-middle shrink-0 mr-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold whitespace-nowrap">
        비공개
      </span>
    ) : null;

  const renderPinButton = (app: VibeApp, sizeClass = 'p-1 rounded-md', iconClass = 'w-3.5 h-3.5') => (
    <>
    {renderPrivateButton(app, sizeClass, iconClass)}
    <button
      type="button"
      title={app.pinned ? '고정 풀기' : '맨 위에 고정'}
      aria-label={app.pinned ? '고정 풀기' : '맨 위에 고정'}
      aria-pressed={!!app.pinned}
      onClick={(e) => {
        e.stopPropagation();
        handleTogglePin(app.id);
      }}
      className={`${sizeClass} transition-colors cursor-pointer ${
        app.pinned
          ? 'bg-amber-400 text-amber-950 hover:bg-amber-300'
          : 'text-neutral-400 hover:text-amber-500 hover:bg-amber-500/20'
      }`}
    >
      <Pin className={`${iconClass} ${app.pinned ? 'fill-current' : ''}`} />
    </button>
    </>
  );

  // 순번을 직접 입력해 같은 분류 안에서 자리 옮기기 (나머지는 1,2,3…으로 다시 매김)
  const handleSetOrder = async (appId: string, position: number) => {
    const before = dataRef.current.apps.map(a => ({ ...a }));
    const apps = dataRef.current.apps.map(a => ({ ...a }));
    const moved = apps.find(a => a.id === appId);
    if (!moved) return;
    const siblings = apps
      .filter(a => a.category === moved.category && a.id !== appId)
      .sort((a, b) => a.order - b.order);
    const index = Math.min(position - 1, siblings.length);
    siblings.splice(index, 0, moved);
    siblings.forEach((a, i) => { a.order = i + 1; });
    if (await persistApps(apps)) {
      sayWithUndo(`${moved.title}: ${index + 1}번으로 옮겼어요`, () => persistApps(before));
    }
  };

  const renderOrderBadge = (app: VibeApp, className: string, suffix = '') => (
    <OrderBadge
      order={app.order}
      className={className}
      suffix={suffix}
      onStart={(begin) => requireAdmin(begin, '순번 바꾸기', '순번을 바꾸려면 관리자 비밀번호를 입력해 주세요.')}
      onSubmit={(position) => handleSetOrder(app.id, position)}
    />
  );

  const handleDirectDeleteApp = (appId: string, appTitle?: string) => {
    requireAdmin(async () => {
      const titleText = appTitle ? `"${appTitle}" ` : '선택한 ';
      if (window.confirm(`${titleText}웹앱 항목을 정말 삭제하시겠습니까?`)) {
        const before = dataRef.current.apps.map(app => ({ ...app }));
        const filtered = dataRef.current.apps.filter(app => app.id !== appId).map(app => ({ ...app }));
        markAppRemoved(appId);
        
        const defaultCategories: CategoryTab[] = [
          { id: 'school', name: data.config.schoolCategoryName || '학교 프로젝트', icon: 'GraduationCap' },
          { id: 'personal', name: data.config.personalCategoryName || '개인 프로젝트', icon: 'Globe' }
        ];
        const categoriesList = data.config.categories && data.config.categories.length > 0 ? data.config.categories : defaultCategories;

        const finalApps: VibeApp[] = [];
        categoriesList.forEach((cat) => {
          const catApps = filtered.filter(a => a.category === cat.id).sort((a, b) => a.order - b.order);
          catApps.forEach((app, i) => { app.order = i + 1; });
          finalApps.push(...catApps);
        });
        const knownCategoryIds = categoriesList.map(c => c.id);
        const otherApps = filtered.filter(a => !knownCategoryIds.includes(a.category));
        finalApps.push(...otherApps);

        if (await persistApps(finalApps)) {
          sayWithUndo(`${titleText}웹앱을 지웠어요.`, () => persistApps(before));
        }
      }
    }, '웹앱 삭제', '웹앱을 삭제하려면 관리자 비밀번호를 입력해 주세요.');
  };
  
  // Sync Statuses
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [dataSource, setDataSource] = useState<'supabase' | 'local'>('local');

  // Drag & Drop Reordering States
  const [draggedAppId, setDraggedAppId] = useState<string | null>(null);
  const [dragOverAppId, setDragOverAppId] = useState<string | null>(null);
  const [dragOverPosition, setDragOverPosition] = useState<'before' | 'after' | null>(null);
  const [isDraggingState, setIsDraggingState] = useState(false);
  const [dragActiveId, setDragActiveId] = useState<string | null>(null);
  const isDraggingFromHandleRef = React.useRef<string | null>(null);

  // Drag & Drop Category States
  const [draggedCatId, setDraggedCatId] = useState<string | null>(null);
  const [dragOverCatId, setDragOverCatId] = useState<string | null>(null);
  const [dragOverCatPosition, setDragOverCatPosition] = useState<'before' | 'after' | null>(null);

  // Drag & Drop Image/Thumbnail States
  const [dragOverImageAppId, setDragOverImageAppId] = useState<string | null>(null);

  // Synchronously reset handle dragging reference on window release
  useEffect(() => {
    const handleGlobalRelease = () => {
      isDraggingFromHandleRef.current = null;
    };
    window.addEventListener('mouseup', handleGlobalRelease);
    window.addEventListener('touchend', handleGlobalRelease);
    return () => {
      window.removeEventListener('mouseup', handleGlobalRelease);
      window.removeEventListener('touchend', handleGlobalRelease);
    };
  }, []);

  const handleCatDragStart = (e: React.DragEvent, id: string) => {
    if (isAdminLocked && !isAdminAuthenticated) {
      e.preventDefault();
      requireAdmin(() => {}, '카테고리 순서 변경', '카테고리 순서를 변경하려면 관리자 비밀번호를 입력해 주세요.');
      return;
    }
    setDraggedCatId(id);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleCatDragOver = (e: React.DragEvent, id: string) => {
    e.preventDefault();
    // 카드나 파일을 끌 때는 탭 끼워 넣기 선을 그리지 않음 (손을 놓은 뒤에도 남던 문제)
    if (!draggedCatId) return;
    if (id === draggedCatId) {
      setDragOverCatId(null);
      setDragOverCatPosition(null);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const position = mouseX > rect.width / 2 ? 'after' : 'before';

    if (dragOverCatId !== id || dragOverCatPosition !== position) {
      setDragOverCatId(id);
      setDragOverCatPosition(position);
    }
  };

  const handleCatDragEnd = () => {
    setDraggedCatId(null);
    setDragOverCatId(null);
    setDragOverCatPosition(null);
  };

  const handleCatDrop = async (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    if (!draggedCatId || draggedCatId === targetId) {
      setDraggedCatId(null);
      setDragOverCatId(null);
      setDragOverCatPosition(null);
      return;
    }

    const updatedCategories = [...categories];
    const draggedIndex = updatedCategories.findIndex(c => c.id === draggedCatId);
    if (draggedIndex !== -1) {
      const [draggedCat] = updatedCategories.splice(draggedIndex, 1);
      const targetIndex = updatedCategories.findIndex(c => c.id === targetId);
      
      let insertIndex = targetIndex;
      if (dragOverCatPosition === 'after') {
        insertIndex = targetIndex + 1;
      }
      updatedCategories.splice(insertIndex, 0, draggedCat);

      // Save updated categories to config
      await handleSaveConfig({
        ...config,
        categories: updatedCategories
      });
    }

    setDraggedCatId(null);
    setDragOverCatId(null);
    setDragOverCatPosition(null);
  };

  const handleCardDragEnter = (e: React.DragEvent, id: string) => {
    e.preventDefault();
    if (draggedAppId) {
      if (id !== draggedAppId && dragOverAppId !== id) {
        setDragOverAppId(id);
      }
    } else {
      const types = e.dataTransfer.types;
      const isExternalDrag = types.includes('Files') || types.includes('text/html') || types.includes('text/uri-list') || types.includes('text/plain');
      if (isExternalDrag) {
        setDragOverImageAppId(id);
      }
    }
  };

  const handleCardDragOver = (e: React.DragEvent, id: string) => {
    e.preventDefault();
    if (!draggedAppId) {
      const types = e.dataTransfer.types;
      const isExternalDrag = types.includes('Files') || types.includes('text/html') || types.includes('text/uri-list') || types.includes('text/plain');
      if (isExternalDrag && dragOverImageAppId !== id) {
        setDragOverImageAppId(id);
      }
    } else {
      if (id === draggedAppId) {
        setDragOverAppId(null);
        setDragOverPosition(null);
        return;
      }

      const rect = e.currentTarget.getBoundingClientRect();
      const isHorizontal = config.layoutId === 'grid' || config.layoutId === 'split';
      
      let position: 'before' | 'after' = 'before';
      if (isHorizontal) {
        const mouseX = e.clientX - rect.left;
        if (mouseX > rect.width / 2) {
          position = 'after';
        }
      } else {
        const mouseY = e.clientY - rect.top;
        if (mouseY > rect.height / 2) {
          position = 'after';
        }
      }

      if (dragOverAppId !== id || dragOverPosition !== position) {
        setDragOverAppId(id);
        setDragOverPosition(position);
      }
    }
  };

  const handleCardDragLeave = (e: React.DragEvent, id: string) => {
    e.preventDefault();
    // Prevent false leaves when hovering over child elements
    if (e.currentTarget && e.relatedTarget && e.currentTarget.contains(e.relatedTarget as Node)) {
      return;
    }
    if (draggedAppId) {
      if (dragOverAppId === id) {
        setDragOverAppId(null);
        setDragOverPosition(null);
      }
    } else {
      if (dragOverImageAppId === id) {
        setDragOverImageAppId(null);
      }
    }
  };

  const updateAppThumbnail = async (appId: string, thumbnail: string) => {
    const updatedApps = data.apps.map(app => {
      if (app.id === appId) {
        return { ...app, thumbnail };
      }
      return app;
    });

    const newData = {
      ...data,
      apps: updatedApps
    };

    setData(newData);
    setSyncStatus('syncing');
    try {
      const result = await savePortalData(newData);
      if (result.success) {
        setSyncStatus('synced');
      } else {
        setSyncStatus('error');
        setSyncError(result.error);
      }
    } catch (err: any) {
      setSyncStatus('error');
      setSyncError(err.message || '저장 오류');
    }
  };

  const handleCardDrop = async (e: React.DragEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverImageAppId(null);

    if (draggedAppId) {
      await handleDrop(e, id);
      return;
    }

    let imageUrl = '';

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const file = e.dataTransfer.files[0];
      if (file.type.startsWith('image/')) {
        try {
          // 고화질로 파일 보관함에 올리고 주소만 저장
          const url = await uploadThumbnailFile(file);
          await updateAppThumbnail(id, url);
        } catch {
          const reader = new FileReader();
          reader.onload = async () => {
            await updateAppThumbnail(id, reader.result as string);
          };
          reader.readAsDataURL(file);
        }
        return;
      }
    }

    const uriList = e.dataTransfer.getData('text/uri-list');
    if (uriList) {
      imageUrl = uriList.split('\n')[0].trim();
    }

    if (!imageUrl) {
      const html = e.dataTransfer.getData('text/html');
      if (html) {
        const match = html.match(/<img[^>]+src="([^">]+)"/i);
        if (match && match[1]) {
          imageUrl = match[1];
        }
      }
    }

    if (!imageUrl) {
      const plainText = e.dataTransfer.getData('text');
      if (plainText && (plainText.startsWith('http://') || plainText.startsWith('https://') || plainText.startsWith('data:image/'))) {
        imageUrl = plainText.trim();
      }
    }

    if (imageUrl) {
      await updateAppThumbnail(id, imageUrl);
    }
  };

  // 카드를 끄는 동안 화면 위·아래 가장자리에 가면 자동 스크롤 (가장자리에 가까울수록 빠르게)
  useEffect(() => {
    if (!draggedAppId) return;
    const TOP = 220; // 위쪽에 붙는 분류 탭 아래까지 감지
    const BOTTOM = 160;
    let speed = 0;
    let frame = 0;
    const onDragOver = (e: DragEvent) => {
      const fromBottom = window.innerHeight - e.clientY;
      if (e.clientY < TOP) speed = -Math.ceil(((TOP - e.clientY) / TOP) * 30);
      else if (fromBottom < BOTTOM) speed = Math.ceil(((BOTTOM - fromBottom) / BOTTOM) * 30);
      else speed = 0;
    };
    const stop = () => { speed = 0; };
    const tick = () => {
      if (speed) window.scrollBy({ top: speed, behavior: 'instant' });
      frame = requestAnimationFrame(tick);
    };
    document.addEventListener('dragover', onDragOver, true);
    document.addEventListener('drop', stop, true);
    document.addEventListener('dragend', stop, true);
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('dragover', onDragOver, true);
      document.removeEventListener('drop', stop, true);
      document.removeEventListener('dragend', stop, true);
    };
  }, [draggedAppId]);

  const handleDragStart = (e: React.DragEvent, id: string) => {
    if (isAdminLocked && !isAdminAuthenticated) {
      e.preventDefault();
      requireAdmin(() => {}, '웹앱 순서 변경', '웹앱 카드의 우선순위를 변경하려면 관리자 비밀번호를 입력해 주세요.');
      return;
    }
    setDraggedAppId(id);
    setIsDraggingState(true);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent, id: string) => {
    e.preventDefault();
    if (id !== draggedAppId && id !== dragOverAppId) {
      setDragOverAppId(id);
    }
  };

  const handleDragEnd = () => {
    setDraggedAppId(null);
    setDragOverAppId(null);
    setDragOverPosition(null);
    setDragActiveId(null);
    isDraggingFromHandleRef.current = null;
    setTimeout(() => {
      setIsDraggingState(false);
    }, 100);
  };

  const [memoLink, setMemoLink] = useState<string | null>(null);

  // '웹앱 바로가기' 같은 링크 버튼: 메모가 있는 사이트면 바로 가지 않고 팝업을 띄운다
  const { counts: clickCounts, recordClick } = useClickCounts();

  const handleLinkClick = (e: React.MouseEvent, link: string) => {
    e.stopPropagation();
    if (!data.apps.some(a => a.private && a.link === link)) recordClick(link);
    if (shouldOpenMemo(link, isAdminAuthenticated)) {
      e.preventDefault();
      setMemoLink(link);
    }
  };

  const handleCardClick = (e: React.MouseEvent, link: string) => {
    if (isDraggingState || draggedAppId) {
      e.preventDefault();
      return;
    }
    if (!data.apps.some(a => a.private && a.link === link)) recordClick(link);
    if (shouldOpenMemo(link, isAdminAuthenticated)) {
      setMemoLink(link);
      return;
    }
    window.open(link, '_blank');
  };

  const handleDrop = async (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (!draggedAppId || draggedAppId === targetId) {
      setDraggedAppId(null);
      setDragOverAppId(null);
      setDragOverPosition(null);
      return;
    }

    // Determine target drop position synchronously from mouse coordinates
    const rect = e.currentTarget.getBoundingClientRect();
    const isHorizontal = config.layoutId === 'grid' || config.layoutId === 'split';
    let dropPosition: 'before' | 'after' = 'before';
    if (isHorizontal) {
      const mouseX = e.clientX - rect.left;
      if (mouseX > rect.width / 2) {
        dropPosition = 'after';
      }
    } else {
      const mouseY = e.clientY - rect.top;
      if (mouseY > rect.height / 2) {
        dropPosition = 'after';
      }
    }

    // Clone all apps
    const allApps = data.apps.map(app => ({ ...app }));
    const draggedApp = allApps.find(a => a.id === draggedAppId);
    const targetApp = allApps.find(a => a.id === targetId);

    if (!draggedApp || !targetApp) {
      setDraggedAppId(null);
      setDragOverAppId(null);
      setDragOverPosition(null);
      return;
    }

    const targetCategory = targetApp.category;
    draggedApp.category = targetCategory;
    draggedApp.extraCategories = (draggedApp.extraCategories || []).filter(c => c !== targetCategory);

    // Filter out dragged app from target category's list
    const targetCategoryApps = allApps
      .filter(a => a.category === targetCategory && a.id !== draggedApp.id)
      .sort((a, b) => a.order - b.order);

    const targetIdx = targetCategoryApps.findIndex(a => a.id === targetId);
    const insertIdx = (dropPosition === 'after' && targetIdx !== -1) ? targetIdx + 1 : (targetIdx === -1 ? targetCategoryApps.length : targetIdx);

    targetCategoryApps.splice(insertIdx, 0, draggedApp);

    // Reassign order strictly 1, 2, 3...
    targetCategoryApps.forEach((app, i) => {
      app.order = i + 1;
    });

    // Reconstruct full list preserving other categories
    const otherApps = allApps.filter(a => a.category !== targetCategory && a.id !== draggedApp.id);
    const defaultCategories: CategoryTab[] = [
      { id: 'school', name: data.config.schoolCategoryName || '학교 프로젝트', icon: 'GraduationCap' },
      { id: 'personal', name: data.config.personalCategoryName || '개인 프로젝트', icon: 'Globe' }
    ];
    const categories = data.config.categories && data.config.categories.length > 0 ? data.config.categories : defaultCategories;

    const finalApps: VibeApp[] = [];
    categories.forEach((cat) => {
      if (cat.id === targetCategory) {
        finalApps.push(...targetCategoryApps);
      } else {
        const catApps = otherApps.filter(a => a.category === cat.id).sort((a, b) => a.order - b.order);
        catApps.forEach((app, i) => { app.order = i + 1; });
        finalApps.push(...catApps);
      }
    });

    const knownIds = categories.map(c => c.id);
    const restApps = otherApps.filter(a => !knownIds.includes(a.category));
    finalApps.push(...restApps);

    const newData: PortalData = {
      ...data,
      apps: finalApps
    };

    // Update state immediately so UI responds on first drop
    setData(newData);
    setDraggedAppId(null);
    setDragOverAppId(null);
    setDragOverPosition(null);
    setSyncStatus('syncing');

    // Save to persistence
    try {
      const result = await savePortalData(newData);
      if (result.success) {
        setSyncStatus('synced');
      } else {
        setSyncStatus('error');
        setSyncError(result.error);
      }
    } catch (err: any) {
      setSyncStatus('error');
      setSyncError(err.message || '저장 오류');
    }
  };

  const handleColumnDrop = async (e: React.DragEvent, category: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (!draggedAppId) return;

    const allApps = data.apps.map(app => ({ ...app }));
    const draggedApp = allApps.find(a => a.id === draggedAppId);
    if (!draggedApp) return;

    draggedApp.category = category;
    draggedApp.extraCategories = (draggedApp.extraCategories || []).filter(c => c !== category);

    const defaultCategories: CategoryTab[] = [
      { id: 'school', name: data.config.schoolCategoryName || '학교 프로젝트', icon: 'GraduationCap' },
      { id: 'personal', name: data.config.personalCategoryName || '개인 프로젝트', icon: 'Globe' }
    ];
    const categories = data.config.categories && data.config.categories.length > 0 ? data.config.categories : defaultCategories;

    const finalApps: VibeApp[] = [];
    categories.forEach((cat) => {
      const catApps = allApps.filter(a => a.category === cat.id && a.id !== draggedApp.id).sort((a, b) => a.order - b.order);
      if (cat.id === category) {
        catApps.push(draggedApp);
      }
      catApps.forEach((app, i) => { app.order = i + 1; });
      finalApps.push(...catApps);
    });

    const knownIds = categories.map(c => c.id);
    const restApps = allApps.filter(a => !knownIds.includes(a.category) && a.id !== draggedApp.id);
    finalApps.push(...restApps);

    const newData: PortalData = {
      ...data,
      apps: finalApps
    };

    setData(newData);
    setDraggedAppId(null);
    setDragOverAppId(null);
    setDragOverPosition(null);
    setSyncStatus('syncing');

    try {
      const result = await savePortalData(newData);
      if (result.success) {
        setSyncStatus('synced');
      } else {
        setSyncStatus('error');
        setSyncError(result.error);
      }
    } catch (err: any) {
      setSyncStatus('error');
      setSyncError(err.message || '저장 오류');
    }
  };

  const toggleThemeMode = async (e: React.MouseEvent<HTMLButtonElement>) => {
    const nextMode = currentMode === 'dark' ? 'light' : 'dark';
    const newConfig = {
      ...config,
      mode: nextMode
    };
    const newData = {
      ...data,
      config: newConfig
    };
    // 누른 자리에서 동그랗게 퍼지며 바뀜 (지원하지 않는 브라우저는 바로 바뀜)
    const doc = document as any;
    if (doc.startViewTransition && !still()) {
      const root = document.documentElement;
      const box = e.currentTarget.getBoundingClientRect();
      root.style.setProperty('--x', `${box.left + box.width / 2}px`);
      root.style.setProperty('--y', `${box.top + box.height / 2}px`);
      root.classList.add('fx-theme');
      const t = doc.startViewTransition(() => flushSync(() => setData(newData)));
      t.ready.catch(() => {});
      t.finished.catch(() => {}).finally(() => root.classList.remove('fx-theme'));
    } else {
      setData(newData);
    }
    // 관리자가 아니면 이 기기 화면에만 적용 (모두의 포털은 바꾸지 않음)
    if (isAdminLocked && !getStoredAdminPassword()) {
      safeSaveToLocalStorage(newData);
      return;
    }
    setSyncStatus('syncing');
    try {
      const result = await savePortalData(newData);
      if (result.success) {
        setSyncStatus('synced');
      } else {
        setSyncStatus('error');
        setSyncError(result.error);
      }
    } catch (err: any) {
      setSyncStatus('error');
      setSyncError(err.message || '저장 오류');
    }
  };

  // Load Initial Data & Real-time Auto Sync across devices
  useEffect(() => {
    async function loadData() {
      setSyncStatus('syncing');
      const result = await fetchPortalData();
      
      // (예전엔 여기서 열 때마다 썸네일을 200x200 저화질로 다시 줄여 저장했음 → 화질 저하 원인이라 없앰)

      setData(result.data);
      setDataSource(result.source);
      if (result.error) {
        setSyncStatus('error');
        setSyncError(result.error);
      } else {
        setSyncStatus('synced');
      }
      setLoading(false);
    }
    loadData();
    // 포털 접속 시 하루 1회(한국 시간 기준, SHA-256 암호화 해시) 방문자를 집계합니다.
    recordAndFetchVisitorStats().then(setVisitorStats);

    // Subscribe to live Postgres changes for real-time multi-device sync
    const unsubscribe = subscribeToPortalData((freshData) => {
      setData(freshData);
      setDataSource('supabase');
      setSyncStatus('synced');
      setSyncCompletedRecently(true);
      setTimeout(() => setSyncCompletedRecently(false), 3000);
    });

    // Auto-refresh when tab/window becomes active (e.g. switching between phone/PC/laptop)
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        fetchPortalData().then(res => {
          if (res.data) {
            setData(res.data);
            setDataSource(res.source);
            if (!res.error) {
              setSyncStatus('synced');
            }
          }
        });
        fetchVisitorStatsOnly().then(setVisitorStats);
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      unsubscribe();
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, []);

  // Manual Force sync handler with distinct visual feedback
  const handleManualSync = async () => {
    if (isManualSyncing) return;
    setIsManualSyncing(true);
    setSyncStatus('syncing');
    setSyncError(null);
    setSyncCompletedRecently(false);

    const startTime = Date.now();
    try {
      const [result, latestVisitors] = await Promise.all([
        fetchPortalData(),
        visitorStats?.needsSqlSetup ? recordAndFetchVisitorStats() : fetchVisitorStatsOnly()
      ]);
      setVisitorStats(latestVisitors);
      
      // Ensure minimum 600ms so user can comfortably see the rotation animation
      const elapsed = Date.now() - startTime;
      if (elapsed < 600) {
        await new Promise(resolve => setTimeout(resolve, 600 - elapsed));
      }

      setData(result.data);
      setDataSource(result.source);
      
      if (result.error) {
        setSyncStatus('error');
        setSyncError(result.error);
        setSyncToastMessage('⚠️ 동기화 실패: ' + result.error);
      } else {
        setSyncStatus('synced');
        setSyncCompletedRecently(true);
        setSyncToastMessage(`☁️ 최신 데이터(${result.data.apps.length}개 웹앱) 동기화 완료!`);
      }
    } catch (err: any) {
      setSyncStatus('error');
      setSyncError(err.message || '동기화 중 오류가 발생했습니다.');
      setSyncToastMessage('⚠️ 동기화 중 오류가 발생했습니다.');
    } finally {
      setIsManualSyncing(false);
      setTimeout(() => {
        setSyncCompletedRecently(false);
      }, 3500);
      setTimeout(() => {
        setSyncToastMessage(null);
      }, 3500);
    }
  };

  // Force sync / reload data
  const handleRefreshSync = () => {
    handleManualSync();
  };

  // Save configurations helper
  const handleSaveConfig = async (newConfig: PortalConfig) => {
    setData(prev => {
      const updatedData = { ...prev, config: newConfig };
      savePortalData(updatedData).then(result => {
        setDataSource(result.source);
        if (result.error) {
          setSyncStatus('error');
          setSyncError(result.error);
        } else {
          setSyncStatus('synced');
        }
      });
      return updatedData;
    });
  };

  // 썸네일이 비어 있는 앱은 링크 사이트의 아이콘을 찾아 자동으로 넣음 (한 번 시도한 앱은 다시 안 함)
  const iconTriedRef = React.useRef<Set<string>>(new Set());
  const autoFillSiteIcons = async (appsList: VibeApp[]) => {
    const targets = appsList.filter(a => !a.thumbnail && a.link && !iconTriedRef.current.has(a.id + '|' + a.link));
    if (!targets.length) return;
    targets.forEach(a => iconTriedRef.current.add(a.id + '|' + a.link));
    const results = await Promise.all(targets.map(async a => [a.id, await findSiteIcon(a.link)] as const));
    const found = new Map(results.filter(([, url]) => !!url));
    if (!found.size) return;
    setData(prev => {
      const updated = {
        ...prev,
        apps: prev.apps.map(a => (!a.thumbnail && found.has(a.id) ? { ...a, thumbnail: found.get(a.id)! } : a)),
      };
      savePortalData(updated);
      return updated;
    });
  };

  // Save app items list helper
  const handleSaveApps = async (newApps: VibeApp[]) => {
    autoFillSiteIcons(newApps);
    setData(prev => {
      const updatedData = { ...prev, apps: newApps };
      savePortalData(updatedData).then(result => {
        setDataSource(result.source);
        if (result.error) {
          setSyncStatus('error');
          setSyncError(result.error);
        } else {
          setSyncStatus('synced');
        }
      });
      return updatedData;
    });
  };

  // Save both config and apps atomically without race conditions
  const handleSaveAll = async (newConfig: PortalConfig, newApps: VibeApp[]) => {
    const updatedData: PortalData = { config: newConfig, apps: newApps };
    setData(updatedData);
    setSyncStatus('syncing');
    try {
      const result = await savePortalData(updatedData);
      setDataSource(result.source);
      if (result.error) {
        setSyncStatus('error');
        setSyncError(result.error);
        setSyncToastMessage('⚠️ 저장 알림: ' + result.error);
      } else {
        setSyncStatus('synced');
        setSyncCompletedRecently(true);
        setSyncToastMessage(`✅ 설정 및 웹앱 (${newApps.length}개) 정상 저장 완료!`);
        setTimeout(() => setSyncCompletedRecently(false), 3000);
        autoFillSiteIcons(newApps);
      }
    } catch (err: any) {
      setSyncStatus('error');
      setSyncError(err.message || '저장 중 오류가 발생했습니다.');
      setSyncToastMessage('⚠️ 저장 실패: ' + (err.message || '오류 발생'));
    }
  };

  const { config, apps } = data;
  const currentMode = config.mode || 'dark';
  const activeTheme = GET_THEME_CLASSES(config.themeId, currentMode);
  const isDark = currentMode === 'dark';
  const schoolCategoryName = config.schoolCategoryName || '학교 프로젝트';
  const personalCategoryName = config.personalCategoryName || '개인 프로젝트';

  // Dynamic Categories Definition
  const defaultCategories: CategoryTab[] = [
    { id: 'school', name: schoolCategoryName, icon: 'GraduationCap' },
    { id: 'personal', name: personalCategoryName, icon: 'Globe' }
  ];
  const categories = config.categories && config.categories.length > 0 ? config.categories : defaultCategories;

  // Helper to determine theme accents by category
  const getCategoryStyles = (catId: string) => {
    const isSchool = catId === 'school';
    const isPersonal = catId === 'personal';
    
    if (isSchool) {
      return {
        hoverBorder: isDark ? 'hover:border-sky-500/40' : 'hover:border-sky-400 hover:shadow-sky-100',
        iconBg: isDark ? 'bg-sky-500/10 text-sky-400 border-sky-500/20 group-hover:shadow-[0_0_12px_rgba(56,189,248,0.15)]' : 'bg-sky-50 text-sky-700 border-sky-200 shadow-sm',
        progressBar: 'bg-sky-500 shadow-[0_0_8px_rgba(56,189,248,0.5)]',
        tag: isDark ? 'bg-sky-500/10 text-sky-300 border border-sky-500/20' : 'bg-sky-50 text-sky-800 border border-sky-200 font-semibold',
        badge: activeTheme.schoolBadge,
        activeBorder: 'border-sky-500 shadow-sky-500/20',
        accentColor: isDark ? 'text-sky-400' : 'text-sky-600'
      };
    } else if (isPersonal) {
      return {
        hoverBorder: isDark ? 'hover:border-purple-500/40' : 'hover:border-purple-400 hover:shadow-purple-100',
        iconBg: isDark ? 'bg-violet-500/10 text-violet-400 border-violet-500/20 group-hover:shadow-[0_0_12px_rgba(167,139,250,0.15)]' : 'bg-violet-50 text-violet-700 border-violet-200 shadow-sm',
        progressBar: 'bg-violet-500 shadow-[0_0_8px_rgba(139,92,246,0.5)]',
        tag: isDark ? 'bg-violet-500/10 text-violet-300 border border-violet-500/20' : 'bg-violet-50 text-violet-800 border border-violet-200 font-semibold',
        badge: activeTheme.personalBadge,
        activeBorder: 'border-violet-500 shadow-violet-500/20',
        accentColor: isDark ? 'text-violet-400' : 'text-violet-600'
      };
    } else {
      return {
        hoverBorder: isDark ? 'hover:border-emerald-500/40' : 'hover:border-emerald-400 hover:shadow-emerald-100',
        iconBg: isDark ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20 group-hover:shadow-[0_0_12px_rgba(16,185,129,0.15)]' : 'bg-emerald-50 text-emerald-700 border-emerald-200 shadow-sm',
        progressBar: 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]',
        tag: isDark ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20' : 'bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold',
        badge: isDark ? 'bg-emerald-950 text-emerald-400 border border-emerald-900/50' : 'bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold',
        activeBorder: 'border-emerald-500 shadow-emerald-500/20',
        accentColor: isDark ? 'text-emerald-400' : 'text-emerald-600'
      };
    }
  };

  // Filters apps based on active category tab, search query, and sorts by order
  const filteredApps = apps
    .filter(app => {
      const matchesCategory = activeTab === 'all' ? true : appInCategory(app, activeTab);
      
      const matchesSearch = 
        matchesChosungOrText(app.title, searchQuery) ||
        (app.description && app.description.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (app.tags && app.tags.some(t => t.toLowerCase().includes(searchQuery.toLowerCase())));
      
      return matchesCategory && matchesSearch;
    })
    .sort((a, b) => {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      if (activeTab === 'all') {
        if (a.category !== b.category) {
          const aIndex = categories.findIndex(c => c.id === a.category);
          const bIndex = categories.findIndex(c => c.id === b.category);
          const aOrder = aIndex !== -1 ? aIndex : 999;
          const bOrder = bIndex !== -1 ? bIndex : 999;
          return aOrder - bOrder;
        }
      }
      return a.order - b.order;
    });

  const openPortalSettings = () => {
    requireAdmin(() => {
      setSettingsInitialTab('general');
      setSettingsEditingAppId(null);
      setShowSettings(true);
    }, '포털 설정 관리자', '포털 정보 및 설정을 변경하려면 관리자 비밀번호를 입력해 주세요.');
  };

  if (loading) {
    return <PortalSkeleton dark={readCachedMode() === 'dark'} />;
  }

  return (
    <div className={`min-h-screen flex flex-col transition-colors duration-300 font-sans relative overflow-clip ${activeTheme.bg}`}>
      
      {/* Premium Background Ambient Glow */}
      <div className="absolute top-0 inset-x-0 h-[600px] overflow-hidden pointer-events-none -z-10">
        <div className={`absolute -top-40 -left-40 w-[600px] h-[600px] rounded-full blur-[160px] opacity-[0.12] transition-all duration-1000 ${
          activeTheme.id === 'indigo' ? 'bg-blue-500' :
          activeTheme.id === 'emerald' ? 'bg-emerald-500' :
          activeTheme.id === 'rosewood' ? 'bg-rose-500' :
          'bg-amber-500'
        }`}></div>
        <div className={`absolute -top-40 -right-40 w-[500px] h-[500px] rounded-full blur-[140px] opacity-[0.08] transition-all duration-1000 ${
          activeTheme.id === 'indigo' ? 'bg-indigo-500' :
          activeTheme.id === 'emerald' ? 'bg-teal-500' :
          activeTheme.id === 'rosewood' ? 'bg-pink-500' :
          'bg-yellow-500'
        }`}></div>
      </div>
      
      {/* Dynamic Floating Subheader for warning if Supabase table or keys are missing */}
      {syncStatus === 'error' && syncError && (
        <div className="bg-amber-500/10 border-b border-amber-500/30 text-amber-300 text-xs px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-inner">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 flex-shrink-0 text-amber-400 animate-pulse" />
            <span className="font-medium truncate">{syncError}</span>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              onClick={handleCopySqlFromBanner}
              className="px-2.5 py-1 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-sm"
            >
              {copiedSqlInBanner ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-300">SQL 복사 완료!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>1초 만에 SQL 복사</span>
                </>
              )}
            </button>
            <button 
              onClick={() => setShowGuide(true)}
              className="px-2.5 py-1 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 rounded-lg text-[11px] font-medium transition-colors cursor-pointer flex items-center gap-1"
            >
              <Database className="w-3.5 h-3.5 text-sky-400" />
              <span>연동 가이드</span>
            </button>
            <button 
              onClick={handleManualSync}
              className="px-2.5 py-1 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-[11px] font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-sm"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isManualSyncing ? 'animate-spin' : ''}`} />
              <span>동기화 다시 시도</span>
            </button>
          </div>
        </div>
      )}

      {/* 방문자 카운터 테이블(001_create_visitor_counter.sql)이 아직 Supabase에 없을 때만 나타나는 원클릭 안내 배너 */}
      {syncStatus !== 'error' && isSupabaseConfigured() && visitorStats?.needsSqlSetup && (
        <div className="bg-emerald-500/10 border-b border-emerald-500/30 text-emerald-200 text-xs px-4 py-2 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Users className="w-4 h-4 flex-shrink-0 text-emerald-400" />
            <span className="font-medium">
              전체 기기 통합 방문자 집계를 켜려면 방문자 카운터 SQL을 Supabase SQL Editor에서 한 번 실행해 주세요.
            </span>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              onClick={handleCopyVisitorSqlFromBanner}
              className="px-2.5 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/40 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-sm"
            >
              {copiedVisitorSqlInBanner ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>방문자 SQL 복사 완료!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>1초 만에 방문자 SQL 복사</span>
                </>
              )}
            </button>
            <button
              onClick={handleManualSync}
              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[11px] font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-sm"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isManualSyncing ? 'animate-spin' : ''}`} />
              <span>실행 후 적용 확인</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Content Dashboard Container */}
      <main className="flex-1 max-w-[1680px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 relative" style={searchFloor && (searchQuery || barFocused) ? { minHeight: `calc(100vh + ${searchFloor}px)` } : undefined}>
        
        <Hero
          title={config.portalTitle || '나의 웹앱 포털'}
          total={apps.length}
          groups={categories.map(cat => ({ cat, count: apps.filter(app => appInCategory(app, cat.id)).length }))}
          activeTab={activeTab}
          onSelect={(id) => {
            setActiveTab(id);
            document.getElementById('category-tabs-section')?.scrollIntoView({ behavior: still() ? 'auto' : 'smooth', block: 'start' });
          }}
          visitorStats={visitorStats}
          search={
            <>
              <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-[#1B6E00]" aria-hidden />
              <input
                id="portal-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="이름·초성·태그 찾기"
                aria-label="웹앱 찾기"
                className="w-full h-11 pl-11 pr-4 rounded-full bg-white text-[#14300A] placeholder-[#4B6B40] text-base sm:text-sm outline-none focus:ring-4 focus:ring-[#FDE047]"
              />
            </>
          }
          tools={
            <>
              {/* 새로 불러오기: 도는 중·끝남·실패를 색으로 알려 줌 */}
              <button
                onClick={handleManualSync}
                disabled={isManualSyncing}
                title={syncStatus === 'error' ? '불러오지 못했어요. 눌러서 다시 시도' : '최신 목록 불러오기'}
                aria-label={syncStatus === 'error' ? '불러오지 못했어요. 다시 시도' : '최신 목록 불러오기'}
                className={`${heroToolBtn} ${syncStatus === 'error' && !isManualSyncing ? 'bg-rose-700 hover:bg-rose-800' : 'bg-[#1B6E00] hover:bg-[#145500]'}`}
              >
                {syncCompletedRecently && !isManualSyncing
                  ? <Check className="w-5 h-5 text-[#FDE047]" />
                  : <RefreshCw className={`w-5 h-5 ${isManualSyncing ? 'animate-spin' : ''}`} />}
              </button>
              <button onClick={() => setShowGuide(true)} title="자료 저장 안내" aria-label="자료 저장 안내" className={`${heroToolBtn} bg-[#1B6E00] hover:bg-[#145500]`}>
                <Database className="w-5 h-5" />
              </button>
              <button
                onClick={toggleThemeMode}
                title={isDark ? '밝은 화면으로' : '어두운 화면으로'}
                aria-label={isDark ? '밝은 화면으로' : '어두운 화면으로'}
                className={`${heroToolBtn} bg-[#1B6E00] hover:bg-[#145500]`}
              >
                {isDark ? <Sun className="w-5 h-5 text-[#FDE047]" /> : <Moon className="w-5 h-5" />}
              </button>
              {isAdminLocked && isAdminAuthenticated && (
                <button
                  onClick={handleAdminLock}
                  title="지금은 관리자 모드(열림)예요. 누르면 잠겨서 방문자 화면이 돼요."
                  aria-label="관리자 모드 잠그기"
                  className={`${heroToolBtn} bg-[#FDE047] hover:bg-[#FACC15] text-[#14300A]`}
                >
                  <Lock className="w-4 h-4" />
                  <span className="hidden lg:inline whitespace-nowrap">관리자 모드 잠그기</span>
                </button>
              )}
              <button
                onClick={openPortalSettings}
                id="settings-trigger-btn"
                aria-label="포털 관리"
                title="포털 관리"
                className={`${heroToolBtn} bg-white hover:bg-[#EAF7E4] text-[#14300A]`}
              >
                {isAdminLocked && !isAdminAuthenticated ? <Lock className="w-4 h-4" /> : <Settings className="w-5 h-5" />}
                <span className="hidden sm:inline whitespace-nowrap">포털 관리</span>
              </button>
            </>
          }
        />

        {/* Categories Tab Selector */}
        {/* 분류 줄: 화면을 내려도 맨 위에 붙어 있음. 위의 빈 칸은 원래 자리를 기억하는 표시 */}
        <div id="category-tabs-section" />
        <div className={`sticky top-0 z-30 -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 py-2.5 mb-6 flex flex-wrap md:flex-nowrap items-center justify-between gap-3 border-b ${activeTheme.bg} ${isDark ? 'border-neutral-200/10' : 'border-slate-200'}`}>
          <div ref={tabStripRef} className={`flex gap-1 p-1.5 border rounded-2xl min-w-0 max-md:flex-1 md:mr-auto overflow-x-auto no-scrollbar relative ${
            isDark ? 'bg-neutral-950/40 border-neutral-800/40' : 'bg-slate-100 border-slate-200 shadow-inner'
          }`}>
            <button
              data-tab="all"
              onClick={() => selectTab('all')}
              className={`relative shrink-0 whitespace-nowrap px-4 py-2.5 rounded-xl text-xs font-semibold tracking-wide transition-all duration-300 cursor-pointer flex items-center gap-2 z-10 overflow-hidden ${
                activeTab === 'all'
                  ? (isDark ? 'text-slate-100 font-extrabold' : 'text-slate-900 font-extrabold shadow-sm')
                  : (isDark ? 'text-neutral-400 hover:text-slate-200' : 'text-slate-600 hover:text-slate-900')
              }`}
            >
              {activeTab === 'all' && (
                <motion.span
                  layoutId="activeTabGlow"
                  className={`absolute inset-0 rounded-xl -z-10 ${
                    isDark ? `${activeTheme.accentBg} border border-white/5` : 'bg-white border border-slate-200 shadow-sm'
                  }`}
                  transition={{ type: 'spring', stiffness: 350, damping: 28 }}
                />
              )}
              <Sparkles className="w-4 h-4 text-amber-500 animate-pulse" />
              전체보기
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                activeTab === 'all'
                  ? (isDark ? 'bg-amber-500/20 text-amber-300' : 'bg-amber-100 text-amber-800')
                  : (isDark ? 'bg-neutral-800/60 text-neutral-500' : 'bg-slate-200 text-slate-600')
              }`}>
                {apps.length}
              </span>
            </button>

            {categories.map((cat) => {
              const count = apps.filter(app => appInCategory(app, cat.id)).length;
              const catStyles = getCategoryStyles(cat.id);
              const isSelected = activeTab === cat.id;
              
              return (
                <div
                  key={cat.id}
                  data-tab={cat.id}
                  draggable={true}
                  onDragStart={(e) => handleCatDragStart(e, cat.id)}
                  onDragOver={(e) => handleCatDragOver(e, cat.id)}
                  onDragEnd={handleCatDragEnd}
                  onDrop={(e) => handleCatDrop(e, cat.id)}
                  className={`relative shrink-0 whitespace-nowrap flex items-center rounded-xl transition-all duration-300 z-10 ${
                    isSelected
                      ? (isDark ? 'text-slate-100 font-extrabold' : 'text-slate-900 font-extrabold shadow-sm')
                      : (isDark ? 'text-neutral-400 hover:text-slate-200' : 'text-slate-600 hover:text-slate-900')
                  } ${draggedCatId === cat.id ? 'opacity-30 border-dashed border-indigo-500/30 scale-95' : ''}`}
                >
                  {/* Vertical Insertion Divider Line for Category Tabs */}
                  {dragOverCatId === cat.id && draggedCatId !== cat.id && dragOverCatPosition && (
                    <div 
                      className={`absolute top-0 bottom-0 w-0.5 bg-gradient-to-b from-indigo-500 via-purple-500 to-indigo-500 shadow-[0_0_8px_rgba(99,102,241,0.6)] z-30 animate-pulse pointer-events-none ${
                        dragOverCatPosition === 'before'
                          ? 'left-0'
                          : 'right-0'
                      }`}
                    >
                      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-white border border-indigo-500 shadow-[0_0_4px_rgba(255,255,255,1)]" />
                    </div>
                  )}

                  {isSelected && (
                    <motion.span
                      layoutId="activeTabGlow"
                      className={`absolute inset-0 rounded-xl -z-10 ${
                        isDark ? `${activeTheme.accentBg} border border-white/5` : 'bg-white border border-slate-200 shadow-sm'
                      }`}
                      transition={{ type: 'spring', stiffness: 350, damping: 28 }}
                    />
                  )}

                  <button
                    type="button"
                    onClick={() => selectTab(cat.id)}
                    className="px-3.5 sm:px-4 py-2.5 text-xs font-semibold tracking-wide cursor-pointer flex items-center gap-2"
                  >
                    <DynamicIcon name={cat.icon || 'Folder'} className={`w-4 h-4 ${catStyles.accentColor}`} />
                    {cat.name}
                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                      isSelected
                        ? (isDark ? 'bg-indigo-500/20 text-indigo-300' : 'bg-indigo-100 text-indigo-700')
                        : (isDark ? 'bg-neutral-800/60 text-neutral-500' : 'bg-slate-200 text-slate-600')
                    }`}>
                      {count}
                    </span>
                  </button>

                  {/* Direct + Button for this category */}
                  <button
                    type="button"
                    title={`"${cat.name}"에 새 웹앱 바로 추가`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleQuickAddApp(cat.id);
                    }}
                    className={`mr-1.5 p-1 rounded-lg transition-all hover:scale-115 active:scale-95 cursor-pointer z-20 ${
                      isSelected
                        ? (isDark ? 'bg-white/20 text-white hover:bg-white hover:text-indigo-950 shadow-sm' : 'bg-indigo-200 text-indigo-800 hover:bg-indigo-600 hover:text-white shadow-sm')
                        : (isDark ? 'bg-neutral-800/80 text-neutral-400 hover:bg-indigo-600 hover:text-white' : 'bg-slate-200 text-slate-600 hover:bg-indigo-600 hover:text-white')
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  </button>
                </div>
              );
            })}
          </div>

          {(barStuck || barFocused) && (
            <div className="order-last md:order-none w-full md:w-auto md:shrink-0 flex items-center gap-2">
            <div className={`relative max-md:flex-1 ${searchQuery ? 'md:w-36' : 'md:w-24'} md:focus-within:w-56 transition-[width] duration-200`}>
              <Search className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${isDark ? 'text-slate-300' : 'text-slate-600'}`} aria-hidden />
              <input
                type="search"
                value={searchQuery}
                onFocus={() => {
                  // 찾은 웹앱이 적어 화면이 짧아져도 찾기 칸이 사라지지 않게 높이를 지켜 둠
                  setSearchFloor(document.getElementById('category-tabs-section')?.offsetTop || 0);
                  setBarFocused(true);
                }}
                onBlur={() => setBarFocused(false)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  document.getElementById('category-tabs-section')?.scrollIntoView({ behavior: 'auto', block: 'start' });
                }}
                placeholder="찾기"
                aria-label="웹앱 찾기 (따라오는 칸)"
                className={`w-full h-11 pl-10 pr-3 rounded-full border text-base md:text-sm outline-none focus:ring-2 focus:ring-[#2DB400] ${
                  isDark ? 'bg-neutral-900 border-neutral-700 text-slate-100 placeholder-slate-400' : 'bg-white border-slate-300 text-slate-900 placeholder-slate-500'
                }`}
              />
            </div>
            <button
              type="button"
              onClick={openPortalSettings}
              title="포털 관리"
              aria-label="포털 관리 (따라오는 버튼)"
              className={`w-11 h-11 shrink-0 rounded-full border flex items-center justify-center cursor-pointer transition-colors ${
                isDark ? 'bg-neutral-900 border-neutral-700 text-slate-100 hover:bg-neutral-800' : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
              }`}
            >
              {isAdminLocked && !isAdminAuthenticated ? <Lock className="w-4 h-4" /> : <Settings className="w-5 h-5" />}
            </button>
            </div>
          )}

          <div className="shrink-0 flex items-center">
            <button
              type="button"
              onClick={() => handleQuickAddApp(activeTab === 'all' ? undefined : activeTab)}
              className="px-3.5 py-2 bg-gradient-to-r from-indigo-600 via-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 active:from-indigo-800 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-indigo-950/30 flex items-center gap-1.5 cursor-pointer hover:scale-105"
              title={activeTab !== 'all' ? `"${categories.find(c => c.id === activeTab)?.name || '현재 페이지'}"에 새 웹앱 추가` : '새 웹앱 등록'}
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span className="whitespace-nowrap text-center leading-tight">
                {activeTab !== 'all' ? categories.find(c => c.id === activeTab)?.name || '웹앱' : '새 웹앱'}
                <br />
                추가
              </span>
            </button>
          </div>
        </div>

        {/* Apps Render Container */}
        {filteredApps.length === 0 ? (
          
          /* Empty state */
          <div className="py-24 text-center max-w-md mx-auto">
            <div className="w-14 h-14 bg-neutral-200/5 border border-neutral-200/10 text-neutral-400 rounded-2xl flex items-center justify-center mx-auto mb-4 animate-pulse">
              <Globe className="w-6 h-6 text-neutral-500" />
            </div>
            <h3 className={`text-base font-semibold ${activeTheme.text}`}>등록된 웹앱이 없습니다</h3>
            <p className="text-xs text-neutral-500 mt-2 leading-relaxed">
              {searchQuery ? '검색어와 일치하는 웹앱 항목을 찾을 수 없습니다.' : '아직 이 카테고리에 등록한 바이브 코딩 앱이 없습니다.'}
            </p>
            {!searchQuery && (
              <button
                onClick={() => {
                  setSettingsInitialTab('apps');
                  setSettingsEditingAppId(null);
                  setShowSettings(true);
                }}
                className="mt-5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg transition-all cursor-pointer shadow-sm shadow-indigo-950/10"
              >
                첫 웹앱 등록하기
              </button>
            )}
          </div>

        ) : (
          
          /* Layout Rendering Dispatch */
          <AnimatePresence mode="wait">
            
            {/* GRID LAYOUT */}
            {config.layoutId === 'grid' && (
              <motion.div
                key="grid"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3 }}
                className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-6"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  if (activeTab) handleColumnDrop(e, activeTab);
                }}
              >
                {filteredApps.map((app, cardIdx) => (
                  <div
                    key={`${activeTab}-${app.id}`}
                    style={{ '--i': Math.min(cardIdx, 11) } as React.CSSProperties}
                    role="button"
                    onClick={(e) => handleCardClick(e, app.link)}
                    draggable={true}
                    onDragStart={(e) => handleDragStart(e, app.id)}
                    onDragEnter={(e) => handleCardDragEnter(e, app.id)}
                    onDragOver={(e) => handleCardDragOver(e, app.id)}
                    onDragLeave={(e) => handleCardDragLeave(e, app.id)}
                    onDragEnd={handleDragEnd}
                    onDrop={(e) => handleCardDrop(e, app.id)}
                    className={`fx-rise group p-6 rounded-2xl border transition-all duration-500 block relative hover:-translate-y-1.5 hover:shadow-2xl hover:shadow-black/10 cursor-pointer ${
                      draggedAppId === app.id ? 'opacity-30 border-dashed border-neutral-700 scale-95' :
                      dragOverAppId === app.id ? 'border-indigo-500 shadow-xl shadow-indigo-500/10' :
                      dragOverImageAppId === app.id ? 'scale-[1.02] border-indigo-500 shadow-lg shadow-indigo-500/20 ring-2 ring-indigo-500/20' :
                      `${activeTheme.cardBg} ${activeTheme.border} ${getCategoryStyles(app.category).hoverBorder}`
                    }`}
                  >
                    {/* Beautiful Insertion Divider Line */}
                    {dragOverAppId === app.id && draggedAppId !== app.id && dragOverPosition && (
                      <div 
                        className={`absolute z-30 pointer-events-none transition-all duration-200 bg-gradient-to-r sm:bg-gradient-to-b from-indigo-500 via-purple-500 to-indigo-500 shadow-[0_0_12px_rgba(99,102,241,0.8)] rounded-full animate-pulse ${
                          dragOverPosition === 'before'
                            ? '-top-3.5 left-0 right-0 h-1 sm:h-auto sm:top-0 sm:bottom-0 sm:-left-3.5 sm:w-1'
                            : '-bottom-3.5 left-0 right-0 h-1 sm:h-auto sm:top-0 sm:bottom-0 sm:-right-3.5 sm:w-1'
                        }`}
                      >
                        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-white border-2 border-indigo-500 shadow-[0_0_6px_rgba(255,255,255,1)]" />
                      </div>
                    )}
                    {/* Image drop overlay */}
                    {dragOverImageAppId === app.id && (
                      <div className="absolute inset-0 bg-neutral-950/90 backdrop-blur-md rounded-2xl flex flex-col items-center justify-center gap-2 border-2 border-dashed border-indigo-500 z-50 animate-fade-in pointer-events-none">
                        <div className="p-3 bg-indigo-500/10 rounded-full border border-indigo-500/20 text-indigo-400">
                          <Upload className="w-6 h-6 animate-pulse" />
                        </div>
                        <div className="text-xs font-bold text-indigo-200">여기에 놓아 썸네일 설정</div>
                        <div className="text-[10px] text-neutral-400">웹 이미지 또는 이미지 파일</div>
                      </div>
                    )}
                    <div className="flex items-start justify-between gap-3">
                      <div className={`p-3 rounded-xl transition-all duration-300 group-hover:scale-110 shadow-sm border ${
                        getCategoryStyles(app.category).iconBg
                      }`}>
                        <DynamicIcon name={app.icon || 'Globe'} className="w-5 h-5" />
                      </div>
                      
                      {/* Priority display order indicator badge */}
                      <div className="flex items-center gap-1.5">
                        {renderOrderBadge(app, 'font-mono text-[10px] text-neutral-500 font-bold')}
                        {renderPinButton(app)}
                        <button
                          type="button"
                          title="웹앱 세부사항 수정"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenAppEdit(app.id);
                          }}
                          className="p-1 hover:bg-indigo-500/20 text-neutral-400 hover:text-indigo-400 rounded-md transition-colors cursor-pointer group/editbtn"
                        >
                          <Settings className="w-3.5 h-3.5 transition-transform group-hover/editbtn:rotate-45" />
                        </button>
                        <button
                          type="button"
                          title="웹앱 바로 삭제"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDirectDeleteApp(app.id, app.title);
                          }}
                          className="p-1 hover:bg-rose-500/20 text-neutral-400 hover:text-rose-400 rounded-md transition-colors cursor-pointer group/delbtn"
                        >
                          <Trash2 className="w-3.5 h-3.5 transition-transform group-hover/delbtn:scale-110" />
                        </button>
                        <div 
                          className="p-1 cursor-grab active:cursor-grabbing hover:bg-neutral-800/20 rounded transition-colors"
                          onMouseDown={() => { isDraggingFromHandleRef.current = app.id; }}
                          onTouchStart={() => { isDraggingFromHandleRef.current = app.id; }}
                          onMouseUp={() => { isDraggingFromHandleRef.current = null; }}
                          onTouchEnd={() => { isDraggingFromHandleRef.current = null; }}
                        >
                          <GripVertical className="w-4 h-4 text-slate-500/50 opacity-40 group-hover:opacity-100 transition-opacity" />
                        </div>
                      </div>
                    </div>

                    {app.thumbnail && (
                      <div className="w-full aspect-square rounded-xl overflow-hidden border border-neutral-200/10 dark:border-white/5 mt-4 bg-black/25">
                        <img 
                          src={app.thumbnail} 
                          alt={app.title} 
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" 
                          loading="lazy" decoding="async" referrerPolicy="no-referrer" 
                        />
                      </div>
                    )}

                    <div className="mt-5">
                      <h3 className={`text-lg group-hover:text-indigo-500 transition-colors flex items-center gap-1.5 font-display ${activeTheme.text}`}>
                        {privateTag(app)}{app.title}
                        <ExternalLink className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-neutral-400 transition-all duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                      </h3>
                      {app.description && (
                        <p className={`text-sm mt-2 leading-relaxed line-clamp-2 ${activeTheme.textMuted}`}>
                          {app.description}
                        </p>
                      )}
                    </div>

                    {/* 최근 30일 클릭 수 막대 (20번이면 가득, 더 눌린 앱이 있으면 그 앱 = 100%) */}
                    {clickCounts && (() => {
                      const clicks = clickCounts[app.link] || 0;
                      const max = Math.max(20, ...data.apps.filter(a => a.category === app.category).map(a => clickCounts[a.link] || 0));
                      return (
                        <div className="mt-4 py-1" title={`최근 30일 ${clicks}번`} aria-label={`최근 30일 ${clicks}번 눌림`}>
                          <div className="h-1.5 w-full bg-neutral-900/40 dark:bg-black/30 rounded-full overflow-hidden border border-neutral-800/10">
                            <div
                              className={`fx-wide h-full rounded-full ${getCategoryStyles(app.category).progressBar}`}
                              style={{ width: `${(clicks / max) * 100}%`, '--i': Math.min(cardIdx, 11) } as React.CSSProperties}
                            ></div>
                          </div>
                        </div>
                      );
                    })()}

                    {/* App tags */}
                    {app.tags && app.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-4 pt-4 border-t border-neutral-200/5 dark:border-white/5">
                        {app.tags.map((tag, i) => (
                          <span
                            key={i}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
                              getCategoryStyles(app.category).tag
                            }`}
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </motion.div>
            )}

            {/* LIST FLOW LAYOUT */}
            {config.layoutId === 'list' && (
              <motion.div
                key="list"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3 }}
                className="space-y-4"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  if (activeTab) handleColumnDrop(e, activeTab);
                }}
              >
                {filteredApps.map((app, cardIdx) => (
                  <div
                    key={`${activeTab}-${app.id}`}
                    style={{ '--i': Math.min(cardIdx, 11) } as React.CSSProperties}
                    draggable={true}
                    onDragStart={(e) => handleDragStart(e, app.id)}
                    onDragEnter={(e) => handleCardDragEnter(e, app.id)}
                    onDragOver={(e) => handleCardDragOver(e, app.id)}
                    onDragLeave={(e) => handleCardDragLeave(e, app.id)}
                    onDragEnd={handleDragEnd}
                    onDrop={(e) => handleCardDrop(e, app.id)}
                    className={`fx-rise group p-5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all duration-300 relative ${
                      draggedAppId === app.id ? 'opacity-30 border-dashed border-neutral-700 scale-95' :
                      dragOverAppId === app.id ? 'border-indigo-500 shadow-md shadow-indigo-500/10' :
                      dragOverImageAppId === app.id ? 'scale-[1.01] border-indigo-500 shadow-md shadow-indigo-500/20 ring-2 ring-indigo-500/20' :
                      `${activeTheme.cardBg} ${activeTheme.border} ${getCategoryStyles(app.category).hoverBorder}`
                    }`}
                  >
                    {/* Beautiful Insertion Divider Line - Horizontal */}
                    {dragOverAppId === app.id && draggedAppId !== app.id && dragOverPosition && (
                      <div 
                        className={`absolute left-0 right-0 h-1 bg-gradient-to-r from-indigo-500 via-purple-500 to-indigo-500 shadow-[0_0_12px_rgba(99,102,241,0.8)] z-30 rounded-full animate-pulse pointer-events-none ${
                          dragOverPosition === 'before'
                            ? '-top-2.5'
                            : '-bottom-2.5'
                        }`}
                      >
                        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-white border-2 border-indigo-500 shadow-[0_0_6px_rgba(255,255,255,1)]" />
                      </div>
                    )}
                    {/* Image drop overlay */}
                    {dragOverImageAppId === app.id && (
                      <div className="absolute inset-0 bg-neutral-950/90 backdrop-blur-md rounded-2xl flex flex-col items-center justify-center border-2 border-dashed border-indigo-500 z-50 animate-fade-in pointer-events-none">
                        <div className="text-xs font-bold text-indigo-200 flex items-center gap-2">
                          <Upload className="w-4 h-4 animate-pulse" />
                          <span>여기에 놓아 썸네일 설정</span>
                        </div>
                      </div>
                    )}
                    <div className="flex items-start gap-4 flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <div 
                          className="p-1 cursor-grab active:cursor-grabbing hover:bg-neutral-800/20 rounded transition-colors"
                          onMouseDown={() => { isDraggingFromHandleRef.current = app.id; }}
                          onTouchStart={() => { isDraggingFromHandleRef.current = app.id; }}
                          onMouseUp={() => { isDraggingFromHandleRef.current = null; }}
                          onTouchEnd={() => { isDraggingFromHandleRef.current = null; }}
                        >
                          <GripVertical className="w-4 h-4 text-slate-500/50 opacity-40 group-hover:opacity-100 transition-opacity" />
                        </div>
                        {app.thumbnail ? (
                          <div className="w-12 h-12 rounded-xl overflow-hidden border border-neutral-200/10 dark:border-white/5 flex-shrink-0 bg-black/25 shadow-sm">
                            <img 
                              src={app.thumbnail} 
                              alt={app.title} 
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" 
                              loading="lazy" decoding="async" referrerPolicy="no-referrer" 
                            />
                          </div>
                        ) : (
                          <div className={`p-3 rounded-xl border transition-all duration-300 group-hover:scale-105 ${
                            getCategoryStyles(app.category).iconBg
                          }`}>
                            <DynamicIcon name={app.icon || 'Globe'} className="w-5 h-5" />
                          </div>
                        )}
                      </div>
                      
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          {renderOrderBadge(app, 'font-mono text-[10px] text-neutral-400 font-bold')}
                          <h3 className={`text-sm font-bold truncate font-display ${activeTheme.text}`}>{privateTag(app)}{app.title}</h3>
                          
                          {/* Mini label indicator */}
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wide uppercase ${
                            getCategoryStyles(app.category).badge
                          }`}>
                            {categories.find(c => c.id === app.category)?.name || app.category.toUpperCase()}
                          </span>
                        </div>
                        {app.description && (
                          <p className={`text-xs leading-relaxed line-clamp-1 font-medium ${activeTheme.textMuted}`}>
                            {app.description}
                          </p>
                        )}
                        {app.tags && app.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {app.tags.map((tag, i) => (
                              <span
                                key={i}
                                className={`text-[10px] font-semibold mr-2 font-mono ${
                                  app.category === 'school' ? 'text-sky-400/80' : app.category === 'personal' ? 'text-purple-400/80' : 'text-emerald-400/80'
                                }`}
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex-shrink-0 flex items-center gap-2 justify-end">
                      {renderPinButton(app, 'p-2.5 rounded-xl border border-neutral-800', 'w-4 h-4')}
                      <button
                        type="button"
                        title="웹앱 세부사항 수정"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenAppEdit(app.id);
                        }}
                        className="p-2.5 rounded-xl border border-neutral-800 hover:border-indigo-500/50 hover:bg-indigo-500/10 text-neutral-400 hover:text-indigo-300 transition-all cursor-pointer group/editbtn"
                      >
                        <Settings className="w-4 h-4 transition-transform group-hover/editbtn:rotate-45" />
                      </button>
                      <button
                        type="button"
                        title="웹앱 바로 삭제"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDirectDeleteApp(app.id, app.title);
                        }}
                        className="p-2.5 rounded-xl border border-neutral-800 hover:border-rose-500/50 hover:bg-rose-500/10 text-neutral-400 hover:text-rose-400 transition-all cursor-pointer group/delbtn"
                      >
                        <Trash2 className="w-4 h-4 transition-transform group-hover/delbtn:scale-110" />
                      </button>
                      <a
                        href={app.link}
                        onClick={(e) => handleLinkClick(e, app.link)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm cursor-pointer hover:scale-[1.02] ${activeTheme.primaryBtn}`}
                      >
                        <span>웹앱 바로가기</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                ))}
              </motion.div>
            )}

            {/* FEATURED FOCUS LAYOUT */}
            {config.layoutId === 'featured' && (
              <motion.div
                key="featured"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3 }}
                className="grid grid-cols-1 lg:grid-cols-12 gap-8"
              >
                {/* Left Side: Large Featured First App Card */}
                {filteredApps.length > 0 && (
                  <div className="lg:col-span-7 flex flex-col">
                    <div
                      draggable={true}
                      onDragStart={(e) => handleDragStart(e, filteredApps[0].id)}
                      onDragEnter={(e) => handleCardDragEnter(e, filteredApps[0].id)}
                      onDragOver={(e) => handleCardDragOver(e, filteredApps[0].id)}
                      onDragLeave={(e) => handleCardDragLeave(e, filteredApps[0].id)}
                      onDragEnd={handleDragEnd}
                      onDrop={(e) => handleCardDrop(e, filteredApps[0].id)}
                      className={`p-8 rounded-3xl border flex-1 flex flex-col justify-between transition-all duration-500 shadow-xl relative group cursor-grab active:cursor-grabbing ${
                        draggedAppId === filteredApps[0].id ? 'opacity-30 border-dashed border-neutral-700 scale-95' :
                        dragOverAppId === filteredApps[0].id ? 'border-indigo-500 shadow-xl shadow-indigo-500/10' :
                        dragOverImageAppId === filteredApps[0].id ? 'scale-[1.01] border-indigo-500 shadow-xl shadow-indigo-500/20 ring-2 ring-indigo-500/20' :
                        `${activeTheme.cardBg} ${activeTheme.border} ${getCategoryStyles(filteredApps[0].category).hoverBorder}`
                      }`}
                    >
                      {/* Beautiful Insertion Divider Line */}
                      {dragOverAppId === filteredApps[0].id && draggedAppId !== filteredApps[0].id && dragOverPosition && (
                        <div 
                          className={`absolute z-30 pointer-events-none transition-all duration-200 bg-gradient-to-r sm:bg-gradient-to-b from-indigo-500 via-purple-500 to-indigo-500 shadow-[0_0_12px_rgba(99,102,241,0.8)] rounded-full animate-pulse ${
                            dragOverPosition === 'before'
                              ? '-top-4 left-0 right-0 h-1 sm:h-auto sm:top-0 sm:bottom-0 sm:-left-4.5 sm:w-1'
                              : '-bottom-4 left-0 right-0 h-1 sm:h-auto sm:top-0 sm:bottom-0 sm:-right-4.5 sm:w-1'
                          }`}
                        >
                          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-white border-2 border-indigo-500 shadow-[0_0_6px_rgba(255,255,255,1)]" />
                        </div>
                      )}
                      {/* Image drop overlay */}
                      {dragOverImageAppId === filteredApps[0].id && (
                        <div className="absolute inset-0 bg-neutral-950/90 backdrop-blur-md rounded-3xl flex flex-col items-center justify-center gap-2 border-2 border-dashed border-indigo-500 z-50 animate-fade-in pointer-events-none">
                          <div className="p-3 bg-indigo-500/10 rounded-full border border-indigo-500/20 text-indigo-400">
                            <Upload className="w-6 h-6 animate-pulse" />
                          </div>
                          <div className="text-xs font-bold text-indigo-200">여기에 놓아 썸네일 설정</div>
                          <div className="text-[10px] text-neutral-400">웹 이미지 또는 이미지 파일</div>
                        </div>
                      )}
                      
                      {/* Highlight absolute design glow decor */}
                      <div className="absolute -right-24 -top-24 w-52 h-52 bg-indigo-500/5 dark:bg-white/[0.02] blur-3xl rounded-full pointer-events-none group-hover:bg-indigo-500/10 transition-all duration-500"></div>
 
                       <div>
                         <div className="flex justify-between items-center">
                           <span className={`px-2.5 py-1 rounded-xl text-[10px] font-bold tracking-wider uppercase border ${
                             getCategoryStyles(filteredApps[0].category).badge
                           }`}>
                             🎯 {categories.find(c => c.id === filteredApps[0].category)?.name || filteredApps[0].category.toUpperCase()} 최우선 추천
                           </span>
                           <div className="flex items-center gap-1.5">
                             <span className="font-mono text-xs text-neutral-400 font-bold">#{filteredApps[0].order} 순위</span>
                             {renderPinButton(filteredApps[0], 'p-1 rounded-lg', 'w-4 h-4')}
                             <button
                               type="button"
                               title="웹앱 세부사항 수정"
                               onClick={(e) => {
                                 e.stopPropagation();
                                 handleOpenAppEdit(filteredApps[0].id);
                               }}
                               className="p-1 hover:bg-indigo-500/20 text-neutral-400 hover:text-indigo-400 rounded-lg transition-colors cursor-pointer group/editbtn"
                             >
                               <Settings className="w-4 h-4 transition-transform group-hover/editbtn:rotate-45" />
                             </button>
                             <button
                               type="button"
                               title="웹앱 바로 삭제"
                               onClick={(e) => {
                                 e.stopPropagation();
                                 handleDirectDeleteApp(filteredApps[0].id, filteredApps[0].title);
                               }}
                               className="p-1 hover:bg-rose-500/20 text-neutral-400 hover:text-rose-400 rounded-lg transition-colors cursor-pointer group/delbtn"
                             >
                               <Trash2 className="w-4 h-4 transition-transform group-hover/delbtn:scale-110" />
                             </button>
                             <div 
                               className="p-1 cursor-grab active:cursor-grabbing hover:bg-neutral-800/20 rounded transition-colors"
                               onMouseDown={() => { isDraggingFromHandleRef.current = filteredApps[0].id; }}
                               onTouchStart={() => { isDraggingFromHandleRef.current = filteredApps[0].id; }}
                               onMouseUp={() => { isDraggingFromHandleRef.current = null; }}
                               onTouchEnd={() => { isDraggingFromHandleRef.current = null; }}
                             >
                               <GripVertical className="w-4 h-4 text-slate-500/40 opacity-40 group-hover:opacity-100 transition-opacity" />
                             </div>
                           </div>
                         </div>

                        <div className="mt-8 flex items-center gap-4">
                          <div className={`p-4 rounded-2xl border ${
                            getCategoryStyles(filteredApps[0].category).iconBg
                          }`}>
                            <DynamicIcon name={filteredApps[0].icon || 'Globe'} className="w-8 h-8" />
                          </div>
                          <div>
                            <h2 className={`text-xl sm:text-2xl font-extrabold tracking-tight font-display ${activeTheme.text}`}>
                              {privateTag(filteredApps[0])}{filteredApps[0].title}
                            </h2>
                            <p className="text-xs text-neutral-500 mt-1.5 truncate max-w-sm font-mono">{filteredApps[0].link}</p>
                          </div>
                        </div>

                        {filteredApps[0].thumbnail && (
                          <div className="w-full max-w-sm aspect-square mx-auto rounded-2xl overflow-hidden border border-neutral-200/10 dark:border-white/5 my-5 bg-black/25">
                            <img 
                              src={filteredApps[0].thumbnail} 
                              alt={filteredApps[0].title} 
                              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-500" 
                              loading="lazy" decoding="async" referrerPolicy="no-referrer" 
                            />
                          </div>
                        )}

                        <p className={`text-sm mt-6 leading-relaxed font-medium ${activeTheme.textMuted}`}>
                          {filteredApps[0].description || '별도의 세부 설명이 지정되지 않은 웹앱 프로젝트 포털 항목입니다. 바로가기 버튼을 통해 앱 작동을 확인하실 수 있습니다.'}
                        </p>

                        {filteredApps[0].tags && filteredApps[0].tags.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mt-8">
                            {filteredApps[0].tags.map((tag, i) => (
                              <span key={i} className={`px-3 py-1 rounded-lg text-xs font-bold border ${activeTheme.badge}`}>
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="mt-12 pt-6 border-t border-neutral-200/5 dark:border-white/5 flex items-center justify-between gap-4 flex-wrap">
                        <span className="text-[11px] text-neutral-500 font-semibold font-mono">WORKSPACE STATE: SYNCED</span>
                        <a
                          href={filteredApps[0].link}
                          onClick={(e) => handleLinkClick(e, filteredApps[0].link)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`px-6 py-3 rounded-xl text-xs font-bold flex items-center gap-2 transition-all shadow-md hover:scale-[1.02] cursor-pointer ${activeTheme.primaryBtn}`}
                        >
                          <span>지금 바로 웹앱 실행하기</span>
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      </div>
                    </div>
                  </div>
                )}

                {/* Right Side: Scrollable simpler vertical checklist of other apps */}
                <div className="lg:col-span-5 space-y-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400 mb-2 font-mono">Portal Dashboard Checklist</h3>
                  
                  {filteredApps.slice(1).length === 0 ? (
                    <div className="p-8 rounded-2xl border border-dashed border-neutral-200/10 text-center text-xs text-neutral-500">
                      그 외 등록된 다른 웹앱이 존재하지 않습니다.
                    </div>
                  ) : (
                    filteredApps.slice(1).map((app, cardIdx) => (
                      <div
                        key={`${activeTab}-${app.id}`}
                        style={{ '--i': Math.min(cardIdx, 11) } as React.CSSProperties}
                        role="button"
                        onClick={(e) => handleCardClick(e, app.link)}
                        draggable={true}
                        onDragStart={(e) => handleDragStart(e, app.id)}
                        onDragEnter={(e) => handleCardDragEnter(e, app.id)}
                        onDragOver={(e) => handleCardDragOver(e, app.id)}
                        onDragLeave={(e) => handleCardDragLeave(e, app.id)}
                        onDragEnd={handleDragEnd}
                        onDrop={(e) => handleCardDrop(e, app.id)}
                        className={`fx-rise group p-4 rounded-xl border flex items-center justify-between gap-3 transition-all duration-300 hover:translate-x-2 relative cursor-pointer ${
                          draggedAppId === app.id ? 'opacity-30 border-dashed border-neutral-700 scale-95' :
                          dragOverAppId === app.id ? 'border-indigo-500 shadow-md shadow-indigo-500/10' :
                          dragOverImageAppId === app.id ? 'scale-[1.01] border-indigo-500 shadow-md shadow-indigo-500/20 ring-2 ring-indigo-500/20' :
                          `${activeTheme.cardBg} ${activeTheme.border} ${getCategoryStyles(app.category).hoverBorder}`
                        }`}
                      >
                        {/* Beautiful Insertion Divider Line - Horizontal */}
                        {dragOverAppId === app.id && draggedAppId !== app.id && dragOverPosition && (
                          <div 
                            className={`absolute left-0 right-0 h-1 bg-gradient-to-r from-indigo-500 via-purple-500 to-indigo-500 shadow-[0_0_12px_rgba(99,102,241,0.8)] z-30 rounded-full animate-pulse pointer-events-none ${
                              dragOverPosition === 'before'
                                ? '-top-2.5'
                                : '-bottom-2.5'
                            }`}
                          >
                            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-white border-2 border-indigo-500 shadow-[0_0_6px_rgba(255,255,255,1)]" />
                          </div>
                        )}
                        {/* Image drop overlay */}
                        {dragOverImageAppId === app.id && (
                          <div className="absolute inset-0 bg-neutral-950/90 backdrop-blur-md rounded-xl flex flex-col items-center justify-center border-2 border-dashed border-indigo-500 z-50 animate-fade-in pointer-events-none">
                            <span className="text-[10px] font-bold text-indigo-200">썸네일 드롭</span>
                          </div>
                        )}
                        <div className="flex items-center gap-3 min-w-0">
                          <div 
                            className="p-1 cursor-grab active:cursor-grabbing hover:bg-neutral-800/20 rounded transition-colors flex-shrink-0"
                            onMouseDown={() => { isDraggingFromHandleRef.current = app.id; }}
                            onTouchStart={() => { isDraggingFromHandleRef.current = app.id; }}
                            onMouseUp={() => { isDraggingFromHandleRef.current = null; }}
                            onTouchEnd={() => { isDraggingFromHandleRef.current = null; }}
                          >
                            <GripVertical className="w-4 h-4 text-slate-500/50 opacity-40 group-hover:opacity-100 transition-opacity flex-shrink-0" />
                          </div>
                          {app.thumbnail ? (
                            <div className="w-10 h-10 rounded-md overflow-hidden border border-neutral-200/10 dark:border-white/5 flex-shrink-0 bg-black/25">
                              <img 
                                src={app.thumbnail} 
                                alt={app.title} 
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" 
                                loading="lazy" decoding="async" referrerPolicy="no-referrer" 
                              />
                            </div>
                          ) : (
                            <div className={`p-2 rounded-lg border flex-shrink-0 ${
                              getCategoryStyles(app.category).iconBg
                            }`}>
                              <DynamicIcon name={app.icon || 'Globe'} className="w-4 h-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <h4 className={`text-xs font-bold font-display truncate ${activeTheme.text}`}>{privateTag(app)}{app.title}</h4>
                            {renderOrderBadge(app, 'text-[10px] text-neutral-500 font-mono font-semibold', ' 순번')}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-shrink-0">
                          {renderPinButton(app)}
                          <button
                            type="button"
                            title="웹앱 세부사항 수정"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenAppEdit(app.id);
                            }}
                            className="p-1 hover:bg-indigo-500/20 text-neutral-400 hover:text-indigo-400 rounded transition-colors cursor-pointer group/editbtn"
                          >
                            <Settings className="w-3.5 h-3.5 transition-transform group-hover/editbtn:rotate-45" />
                          </button>
                          <button
                            type="button"
                            title="웹앱 바로 삭제"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDirectDeleteApp(app.id, app.title);
                            }}
                            className="p-1 hover:bg-rose-500/20 text-neutral-400 hover:text-rose-400 rounded transition-colors cursor-pointer group/delbtn"
                          >
                            <Trash2 className="w-3.5 h-3.5 transition-transform group-hover/delbtn:scale-110" />
                          </button>
                          <ChevronRight className="w-4 h-4 text-neutral-500 flex-shrink-0 transition-transform group-hover:translate-x-1" />
                        </div>
                      </div>
                    ))
                  )}
                </div>

              </motion.div>
            )}

            {/* COMPACT SPLIT LAYOUT (학교 / 개인 / 기타 동적 다단 분할 레이아웃) */}
            {config.layoutId === 'split' && (
              <motion.div
                key="split"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3 }}
                className={`grid grid-cols-1 ${
                  activeTab === 'all' 
                    ? categories.length === 2 
                      ? 'md:grid-cols-2' 
                      : 'md:grid-cols-3' 
                    : ''
                } gap-8`}
              >
                {categories.map((cat) => {
                  const isVisible = activeTab === 'all' || activeTab === cat.id;
                  if (!isVisible) return null;

                  const catAppsSplit = apps
                    .filter(app => appInCategory(app, cat.id) && 
                      (matchesChosungOrText(app.title, searchQuery) || 
                       (app.description && app.description.toLowerCase().includes(searchQuery.toLowerCase()))))
                    .sort(comparePinnedThenOrder);

                  const catStyles = getCategoryStyles(cat.id);

                  return (
                    <div
                      key={cat.id}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => handleColumnDrop(e, cat.id)}
                      className="space-y-4 p-5 rounded-3xl bg-neutral-900/10 dark:bg-black/25 border border-neutral-200/10 dark:border-white/5 shadow-xl transition-all duration-300"
                    >
                      <div className="flex items-center justify-between border-b border-neutral-200/10 dark:border-white/5 pb-4">
                        <h3 className={`text-sm font-extrabold flex items-center gap-2 font-display ${activeTheme.text}`}>
                          <DynamicIcon name={cat.icon || 'Folder'} className={`w-4 h-4 ${catStyles.accentColor}`} />
                          {cat.name} ({catAppsSplit.length})
                        </h3>
                        <span className="text-[10px] text-neutral-500 uppercase tracking-widest font-bold font-mono">
                          {cat.id.toUpperCase().substring(0, 8)}
                        </span>
                      </div>

                      <div className="space-y-3.5">
                        {catAppsSplit.length === 0 ? (
                          <div className="p-8 rounded-2xl border border-dashed border-neutral-200/10 text-center text-xs text-neutral-500">
                            {cat.name} 탭에 일치하는 웹앱이 없습니다.
                          </div>
                        ) : (
                          catAppsSplit.map((app, cardIdx) => (
                            <div
                              key={`${activeTab}-${app.id}`}
                              style={{ '--i': Math.min(cardIdx, 11) } as React.CSSProperties}
                              role="button"
                              onClick={(e) => handleCardClick(e, app.link)}
                              draggable={true}
                              onDragStart={(e) => handleDragStart(e, app.id)}
                              onDragEnter={(e) => handleCardDragEnter(e, app.id)}
                              onDragOver={(e) => handleCardDragOver(e, app.id)}
                              onDragLeave={(e) => handleCardDragLeave(e, app.id)}
                              onDragEnd={handleDragEnd}
                              onDrop={(e) => handleCardDrop(e, app.id)}
                              className={`fx-rise group p-4 rounded-2xl border block transition-all duration-300 hover:shadow-lg relative ${catStyles.hoverBorder} cursor-pointer ${
                                draggedAppId === app.id ? 'opacity-30 border-dashed border-neutral-700 scale-95' :
                                dragOverAppId === app.id ? `${catStyles.activeBorder} shadow-md` :
                                dragOverImageAppId === app.id ? `scale-[1.01] ${catStyles.activeBorder} shadow-md ring-2 ring-indigo-500/20` :
                                `${activeTheme.cardBg} ${activeTheme.border}`
                              }`}
                            >
                              {/* Beautiful Insertion Divider Line - Horizontal */}
                              {dragOverAppId === app.id && draggedAppId !== app.id && dragOverPosition && (
                                <div 
                                  className={`absolute left-0 right-0 h-1 bg-gradient-to-r from-indigo-500 via-purple-500 to-indigo-500 shadow-[0_0_12px_rgba(99,102,241,0.8)] z-30 rounded-full animate-pulse pointer-events-none ${
                                    dragOverPosition === 'before'
                                      ? '-top-2'
                                      : '-bottom-2'
                                  }`}
                                >
                                  <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-white border-2 border-indigo-500 shadow-[0_0_6px_rgba(255,255,255,1)]" />
                                </div>
                              )}
                              {/* Image drop overlay */}
                              {dragOverImageAppId === app.id && (
                                <div className="absolute inset-0 bg-neutral-950/90 backdrop-blur-md rounded-2xl flex flex-col items-center justify-center border-2 border-dashed border-indigo-500 z-50 animate-fade-in pointer-events-none">
                                  <span className="text-[10px] font-bold text-indigo-200">썸네일 드롭</span>
                                </div>
                              )}
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <div 
                                    className="p-1 cursor-grab active:cursor-grabbing hover:bg-neutral-800/20 rounded transition-colors flex-shrink-0"
                                    onMouseDown={() => { isDraggingFromHandleRef.current = app.id; }}
                                    onTouchStart={() => { isDraggingFromHandleRef.current = app.id; }}
                                    onMouseUp={() => { isDraggingFromHandleRef.current = null; }}
                                    onTouchEnd={() => { isDraggingFromHandleRef.current = null; }}
                                  >
                                    <GripVertical className="w-3.5 h-3.5 text-slate-500/55 opacity-40 group-hover:opacity-100 transition-opacity flex-shrink-0" />
                                  </div>
                                  {app.thumbnail ? (
                                    <div className="w-10 h-10 rounded-md overflow-hidden border border-neutral-200/10 dark:border-white/5 flex-shrink-0 bg-black/25">
                                      <img 
                                        src={app.thumbnail} 
                                        alt={app.title} 
                                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" 
                                        loading="lazy" decoding="async" referrerPolicy="no-referrer" 
                                      />
                                    </div>
                                  ) : (
                                    <div className={`p-1.5 rounded-lg ${catStyles.iconBg}`}>
                                      <DynamicIcon name={app.icon || 'Globe'} className="w-3.5 h-3.5" />
                                    </div>
                                  )}
                                  <h4 className={`text-xs font-bold font-display truncate ${activeTheme.text}`}>{privateTag(app)}{app.title}</h4>
                                </div>
                                <div className="flex items-center gap-1.5 flex-shrink-0">
                                  {renderOrderBadge(app, 'font-mono text-[9px] text-neutral-500 font-bold')}
                                  {renderPinButton(app)}
                                  <button
                                    type="button"
                                    title="웹앱 세부사항 수정"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenAppEdit(app.id);
                                    }}
                                    className="p-1 hover:bg-indigo-500/20 text-neutral-400 hover:text-indigo-400 rounded transition-colors cursor-pointer group/editbtn"
                                  >
                                    <Settings className="w-3.5 h-3.5 transition-transform group-hover/editbtn:rotate-45" />
                                  </button>
                                  <button
                                    type="button"
                                    title="웹앱 바로 삭제"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDirectDeleteApp(app.id, app.title);
                                    }}
                                    className="p-1 hover:bg-rose-500/20 text-neutral-400 hover:text-rose-400 rounded transition-colors cursor-pointer group/delbtn"
                                  >
                                    <Trash2 className="w-3.5 h-3.5 transition-transform group-hover/delbtn:scale-110" />
                                  </button>
                                </div>
                              </div>
                              {app.description && (
                                <p className={`text-[11px] mt-2.5 line-clamp-2 leading-relaxed font-medium ${activeTheme.textMuted}`}>
                                  {app.description}
                                </p>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  );
                })}
              </motion.div>
            )}

          </AnimatePresence>
        )}
      </main>

      {/* Footer Branding (Subtle, humble, elegant) */}
      <footer className="py-8 mt-auto border-t border-neutral-200/5 text-center text-[11px] text-neutral-500 max-w-[1680px] w-full mx-auto px-4">
        {visitorStats && (
          <div className="mb-3 flex items-center justify-center">
            <div
              className={`inline-flex items-center gap-2 px-3.5 py-1 rounded-full border text-[11px] font-medium ${
                isDark
                  ? 'bg-neutral-900/50 border-neutral-800 text-neutral-300'
                  : 'bg-white/80 border-slate-200 text-slate-600 shadow-xs'
              }`}
            >
              <Users className="w-3.5 h-3.5 text-emerald-500" />
              <span>
                오늘 방문자{' '}
                <strong className="font-mono font-bold">
                  {visitorStats.today.toLocaleString('ko-KR')}
                </strong>
                명
              </span>
              <span className="opacity-40">•</span>
              <span>
                누적 방문자{' '}
                <strong className="font-mono font-bold">
                  {visitorStats.total.toLocaleString('ko-KR')}
                </strong>
                명
              </span>
            </div>
          </div>
        )}
        <p>© 2026 {config.portalTitle || 'Vibe App Coding Portal'}. All rights reserved.</p>
        <p className="mt-1 font-mono text-[10px] text-neutral-600">
          Built with React & Supabase Backend • Deployed on Vercel
        </p>
      </footer>

      {/* Sidebar Overlay Settings Panel */}
      <AnimatePresence>
        {showSettings && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.5 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowSettings(false)}
              className="fixed inset-0 bg-black z-50 cursor-pointer"
            />
            
            {/* Sidebar drawer container */}
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="fixed right-0 top-0 bottom-0 z-50 h-full w-full max-w-md"
            >
              <SettingsPanel
                config={config}
                apps={apps}
                onSaveConfig={handleSaveConfig}
                onSaveApps={handleSaveApps}
                onSaveAll={handleSaveAll}
                onClose={() => setShowSettings(false)}
                initialTab={settingsInitialTab}
                initialEditingAppId={settingsEditingAppId}
                initialCategory={settingsInitialCategory}
                onLockAdmin={handleAdminLock}
              />
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Admin Password Verification Modal */}
      <AdminPasswordModal
        isOpen={showPasswordModal}
        onClose={() => {
          setShowPasswordModal(false);
          setPendingAdminAction(null);
        }}
        onSuccess={handleAdminAuthSuccess}
        expectedPassword={isSupabaseConfigured() ? undefined : (config.adminPassword || '1234')}
        title={passwordModalTitle}
        description={passwordModalDesc}
      />

      {/* Supabase Guide Modal */}
      <AnimatePresence>
        {showGuide && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.6 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowGuide(false)}
              className="absolute inset-0 bg-black cursor-pointer"
            />

            {/* Modal Body */}
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="fx-sheet relative bg-neutral-950 text-neutral-100 rounded-t-2xl sm:rounded-2xl max-w-lg w-full border border-neutral-800 shadow-2xl z-10 overflow-hidden"
            >
              <SupabaseGuide onClose={() => setShowGuide(false)} />
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Real-time Sync Toast Notification */}
      <AnimatePresence>
        {syncToastMessage && (
          <motion.div
            role="status"
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            transition={{ type: 'spring', stiffness: 420, damping: 24 }}
            className="fixed bottom-24 sm:bottom-6 inset-x-4 mx-auto w-fit max-w-[calc(100vw-2rem)] sm:max-w-lg z-50 flex items-center gap-3 pl-3 pr-2 py-2 rounded-2xl bg-neutral-900 text-white text-sm shadow-2xl"
          >
            {!/^[⚠🔒📋☁✅]/u.test(syncToastMessage) && <svg className="fx-tick w-6 h-6 shrink-0" viewBox="0 0 24 24" aria-hidden><circle cx="12" cy="12" r="12" fill="#FBBF24" /><path d="M7 12.5l3.5 3.5L17 9" pathLength={1} /></svg>}
            <span className="py-1.5 pr-1.5">{syncToastMessage}</span>
            {toastUndo?.message === syncToastMessage && (
              <button
                type="button"
                onClick={() => { const { undo } = toastUndo; setToastUndo(null); setSyncToastMessage(null); undo(); }}
                className="shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl bg-white text-neutral-900 hover:bg-amber-200 cursor-pointer"
              >
                되돌리기
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {memoLink && <MemoModal link={memoLink} onClose={() => setMemoLink(null)} />}

      {/* 맨 위로 가는 플로팅 버튼 */}
      <AnimatePresence>
        {showScrollTop && (
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 16, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.9 }}
            transition={{ duration: 0.2 }}
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            aria-label="맨 위로"
            title="맨 위로"
            className={`fixed bottom-6 right-6 z-40 w-12 h-12 rounded-full flex items-center justify-center shadow-xl ${activeTheme.primaryBtn}`}
          >
            <ArrowUp className="w-5 h-5" />
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
