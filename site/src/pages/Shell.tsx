import { useState, useSyncExternalStore } from 'react'
import { Link, Outlet, useLocation } from 'react-router'
import '../ui/styles.css'
import type { ViewAs } from '../auth/viewAs'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Tag } from '../ui/Tag'
import { ToastProvider } from '../ui/Toast'
import { adminNav, isActive, playerNav, type NavItem } from './nav'

export const DESKTOP_QUERY = '(min-width: 900px)'

function subscribe(onChange: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {}
  const query = window.matchMedia(DESKTOP_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/** True from 900px wide up, where the top bar replaces the phone menu. Phone first when it cannot tell. */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => typeof window.matchMedia === 'function' && window.matchMedia(DESKTOP_QUERY).matches,
    () => false,
  )
}

export interface ShellSession {
  name: string
  /** A full admin. */
  isAdmin: boolean
  /** A read-only admin: sees the admin screens, changes nothing. */
  isReadAdmin?: boolean
  /** The role a full admin is previewing, or null/absent. While set, isAdmin and isReadAdmin describe that role. */
  viewingAs?: ViewAs | null
  /** Whether the menu shows My factions: the person is on the roster and the season has not started. */
  onRoster: boolean
  /** Shown in the desktop bar, such as "Season 1, live". */
  seasonLabel?: string
}

function Brand() {
  return (
    <Link className="brand" to="/">
      Root <i>League</i>
    </Link>
  )
}

function NavLinks({ items, pathname }: { items: NavItem[]; pathname: string }) {
  return items.map((item) => {
    const on = isActive(item, pathname)
    return (
      <Link key={item.to} to={item.to} className={on ? 'on' : undefined} aria-current={on ? 'page' : undefined}>
        {item.label}
      </Link>
    )
  })
}

const VIEW_AS_LABEL: Record<ViewAs, string> = { read_admin: 'read-only admin', player: 'player' }

/** Only a real full admin may preview. While previewing, isAdmin is false, so the preview itself counts. */
const canPreview = (session: ShellSession) => session.isAdmin || (session.viewingAs ?? null) !== null

function ViewAsSelect({ session, onViewAs }: { session: ShellSession; onViewAs?: (v: ViewAs | null) => void }) {
  if (!canPreview(session)) return null
  return (
    <label className="viewas">
      <span>View as</span>
      <select value={session.viewingAs ?? ''} onChange={(e) => onViewAs?.(e.target.value === '' ? null : (e.target.value as ViewAs))}>
        <option value="">Admin (you)</option>
        <option value="read_admin">Read-only admin</option>
        <option value="player">Player</option>
      </select>
    </label>
  )
}

/** Across the top of every page while previewing, with the way out. The player preview has no admin bar, so this is it. */
function PreviewBand({ viewingAs, onViewAs }: { viewingAs: ViewAs; onViewAs?: (v: ViewAs | null) => void }) {
  return (
    <div className="preview-band" role="status" aria-label="Preview">
      <span>Viewing as {VIEW_AS_LABEL[viewingAs]}</span>
      <Button size="sm" className="band-btn" onClick={() => onViewAs?.(null)}>
        Stop previewing
      </Button>
    </div>
  )
}

type OnViewAs = (v: ViewAs | null) => void

function DesktopHeader({ session, pathname, onSignOut, onViewAs }: { session: ShellSession; pathname: string; onSignOut?: () => void; onViewAs?: OnViewAs }) {
  return (
    <header>
      <div className="band">
        <div className="dtop top">
          <Brand />
          <nav aria-label="Main">
            <NavLinks items={playerNav(session.onRoster)} pathname={pathname} />
          </nav>
          <div className="right">
            {session.seasonLabel ? <span className="who">{session.seasonLabel}</span> : null}
            <span className="who">
              Signed in as <b>{session.name}</b>
            </span>
            {session.isAdmin || session.isReadAdmin ? <Tag tone="adm">{session.isAdmin ? 'Admin' : 'Read-only admin'}</Tag> : null}
            <Button size="sm" className="band-btn" onClick={onSignOut}>
              Sign out
            </Button>
          </div>
        </div>
      </div>
      {session.isAdmin || session.isReadAdmin ? (
        <div className="band adm">
          <div className="dtop adminbar">
            <span className="kicker">Admin</span>
            <nav aria-label="Admin">
              <NavLinks items={adminNav(session.isAdmin)} pathname={pathname} />
            </nav>
            <ViewAsSelect session={session} onViewAs={onViewAs} />
          </div>
        </div>
      ) : null}
    </header>
  )
}

function PhoneHeader({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <header className="band">
      <div className="bar">
        <Brand />
        <button
          type="button"
          className="menu-btn"
          aria-label={open ? 'Close menu' : 'Menu'}
          aria-expanded={open}
          aria-controls="phone-menu"
          onClick={onToggle}
        >
          <Icon name={open ? 'close' : 'menu'} size={22} />
        </button>
      </div>
    </header>
  )
}

function MenuPanel({ session, pathname, onSignOut, onViewAs }: { session: ShellSession; pathname: string; onSignOut?: () => void; onViewAs?: OnViewAs }) {
  const link = (item: NavItem) => (
    <Link key={item.to} to={item.to} className={isActive(item, pathname) ? 'mlink on' : 'mlink'}>
      {item.label}
    </Link>
  )
  return (
    <nav id="phone-menu" className="page menu" aria-label="Menu">
      <div>{playerNav(session.onRoster).map(link)}</div>
      {session.isAdmin || session.isReadAdmin ? (
        <div className="stack8">
          <div className="kicker">Admin only</div>
          {adminNav(session.isAdmin).map(link)}
        </div>
      ) : null}
      <ViewAsSelect session={session} onViewAs={onViewAs} />
      <Button onClick={onSignOut}>Sign out</Button>
    </nav>
  )
}

/**
 * The frame around every signed-in page: the header band with the phone menu or the desktop bar, the admin
 * bar for an admin only, and the page itself through the router outlet. It reads no data: the session comes in.
 */
export function Shell({ session, onSignOut, onViewAs }: { session: ShellSession; onSignOut?: () => void; onViewAs?: OnViewAs }) {
  const isDesktop = useIsDesktop()
  const { pathname, key } = useLocation()
  // The menu closes on its own when the route changes, because it remembers which location opened it.
  const [openedAt, setOpenedAt] = useState<string | null>(null)
  const menuOpen = !isDesktop && openedAt === key

  return (
    <ToastProvider>
      <div className="lg">
        <a className="sr" href="#main">
          Skip to content
        </a>
        {session.viewingAs ? <PreviewBand viewingAs={session.viewingAs} onViewAs={onViewAs} /> : null}
        {isDesktop ? (
          <DesktopHeader session={session} pathname={pathname} onSignOut={onSignOut} onViewAs={onViewAs} />
        ) : (
          <PhoneHeader open={menuOpen} onToggle={() => setOpenedAt(menuOpen ? null : key)} />
        )}
        {menuOpen ? (
          <MenuPanel session={session} pathname={pathname} onSignOut={onSignOut} onViewAs={onViewAs} />
        ) : (
          <main id="main" className="page">
            <Outlet />
          </main>
        )}
      </div>
    </ToastProvider>
  )
}
