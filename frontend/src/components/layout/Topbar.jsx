import { Bell, CheckCheck, ChevronDown, LogOut, PanelLeftClose, PanelLeftOpen, UserRound } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getApiErrorMessage } from '../../api/client.js'
import { getNotifications, getUnreadNotificationCount, markAllNotificationsRead, markNotificationRead } from '../../api/notificationApi.js'
import { useAuth } from '../../auth/useAuth.js'
import ThemeToggle from './ThemeToggle.jsx'

function initials(name = '') {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'U'
}

export default function Topbar({ title, user, collapsed, onToggleSidebar }) {
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [notificationRows, setNotificationRows] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [notificationLoading, setNotificationLoading] = useState(false)
  const [notificationError, setNotificationError] = useState('')
  const { logout } = useAuth()

  const refreshCount = useCallback(async () => {
    try { const result = await getUnreadNotificationCount(); setUnreadCount(result.unreadCount ?? 0) }
    catch { /* The API client's 401 handler ends a stale session. */ }
  }, [])

  useEffect(() => {
    let mounted = true
    const poll = async () => {
      try { const result = await getUnreadNotificationCount(); if (mounted) setUnreadCount(result.unreadCount ?? 0) }
      catch { /* Keep the topbar quiet; the history page displays actionable errors. */ }
    }
    poll()
    const timer = window.setInterval(poll, 60_000)
    return () => { mounted = false; window.clearInterval(timer) }
  }, [user?.id])

  useEffect(() => {
    let mounted = true
    let timer
    if (notificationsOpen) {
      timer = window.setTimeout(() => {
        setNotificationLoading(true); setNotificationError('')
        getNotifications({ page: 1, pageSize: 6 }).then((result) => { if (mounted) setNotificationRows(result.notifications ?? []) })
          .catch((error) => { if (mounted) setNotificationError(getApiErrorMessage(error, 'Could not load notifications.')) })
          .finally(() => { if (mounted) setNotificationLoading(false) })
      }, 0)
    }
    return () => { mounted = false; if (timer) window.clearTimeout(timer) }
  }, [notificationsOpen])

  async function markRead(id) {
    try {
      await markNotificationRead(id)
      setNotificationRows((rows) => rows.map((row) => row.id === id ? { ...row, is_read: true } : row))
      await refreshCount()
    } catch (error) { setNotificationError(getApiErrorMessage(error, 'Could not update this notification.')) }
  }

  async function readAll() {
    try {
      await markAllNotificationsRead()
      setNotificationRows((rows) => rows.map((row) => ({ ...row, is_read: true })))
      setUnreadCount(0)
    } catch (error) { setNotificationError(getApiErrorMessage(error, 'Could not update notifications.')) }
  }

  return (
    <div className="topbar">
      <div className="topbar-heading"><div className="breadcrumb">SECUREGUARD <span>/</span> WORKSPACE</div><h1>{title}</h1></div>
      <div className="topbar-actions">
        <button type="button" className="icon-button desktop-collapse-button" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={onToggleSidebar}>
          {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
        <ThemeToggle />
        <div className="popover-anchor">
          <button type="button" className="icon-button notification-button" aria-label="Notifications" aria-expanded={notificationsOpen} onClick={() => { setNotificationsOpen((value) => !value); setProfileOpen(false) }}>
            <Bell size={19} />{unreadCount > 0 && <span className="notification-count" aria-label={`${unreadCount} unread`}>{unreadCount > 99 ? '99+' : unreadCount}</span>}
          </button>
          {notificationsOpen && <div className="floating-popover notification-popover"><div className="notification-popover-heading"><strong>Notifications</strong>{unreadCount > 0 && <button type="button" onClick={readAll}><CheckCheck size={14} /> Read all</button>}</div>
            {notificationError && <p role="alert" className="notification-popover-error">{notificationError}</p>}
            {notificationLoading ? <p>Loading notifications…</p> : notificationRows.length ? <div className="notification-popover-list">{notificationRows.map((item) => <button type="button" className={`notification-popover-item${item.is_read ? '' : ' is-unread'}`} key={item.id} onClick={() => !item.is_read && markRead(item.id)}><strong>{item.title}</strong><span>{item.message}</span><small>{item.created_at ? new Date(item.created_at).toLocaleString() : ''}</small></button>)}</div> : !notificationError && <p>You have no notifications yet.</p>}
            <Link to="/notifications" className="notification-popover-link" onClick={() => setNotificationsOpen(false)}>View notification history</Link>
          </div>}
        </div>
        <div className="profile-divider" />
        <div className="popover-anchor">
          <button type="button" className="profile-trigger" aria-expanded={profileOpen} onClick={() => { setProfileOpen((value) => !value); setNotificationsOpen(false) }}>
            <span className="avatar">{initials(user.name)}</span>
            <span className="profile-copy"><strong>{user.name}</strong><small>{user.role.replaceAll('_', ' ')}</small></span>
            <ChevronDown size={15} className="profile-chevron" />
          </button>
          {profileOpen && <div className="floating-popover profile-popover"><div className="profile-popover-user"><UserRound size={17} /><span>{user.email}</span></div><button type="button" onClick={logout}><LogOut size={16} /> Sign out</button></div>}
        </div>
      </div>
    </div>
  )
}
