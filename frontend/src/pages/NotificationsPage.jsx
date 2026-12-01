import { useCallback, useEffect, useState } from 'react'
import { CheckCheck, Bell, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { getApiErrorMessage } from '../api/client.js'
import { getNotifications, markAllNotificationsRead, markNotificationRead } from '../api/notificationApi.js'

function displayTime(value) {
  if (!value) return 'Time unavailable'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Time unavailable' : date.toLocaleString()
}

export default function NotificationsPage() {
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try { setData(await getNotifications({ page, pageSize: 20, ...(filter === 'all' ? {} : { read: String(filter === 'read') }) })) }
    catch (err) { setError(getApiErrorMessage(err, 'Notifications could not be loaded.')) }
    finally { setLoading(false) }
  }, [filter, page])

  useEffect(() => {
    const timer = window.setTimeout(load, 0)
    return () => window.clearTimeout(timer)
  }, [load])

  async function readOne(id) {
    setBusyId(id); setError('')
    try { await markNotificationRead(id); await load() }
    catch (err) { setError(getApiErrorMessage(err, 'Notification could not be updated.')) }
    finally { setBusyId('') }
  }

  async function readAll() {
    setBusyId('all'); setError('')
    try { await markAllNotificationsRead(); await load() }
    catch (err) { setError(getApiErrorMessage(err, 'Notifications could not be updated.')) }
    finally { setBusyId('') }
  }

  const pagination = data?.pagination
  return (
    <section className="notifications-page">
      <div className="directory-heading">
        <div><p className="eyebrow">YOUR INBOX</p><h2>Notifications</h2><p>Updates for your SecureGuard account.</p></div>
        <button className="secondary-button" type="button" onClick={readAll} disabled={busyId === 'all' || !data?.notifications?.some((item) => !item.is_read)}><CheckCheck size={16} /> Mark all read</button>
      </div>
      <div className="notification-toolbar">
        <label>Show <select value={filter} onChange={(event) => { setFilter(event.target.value); setPage(1) }}><option value="all">All</option><option value="unread">Unread</option><option value="read">Read</option></select></label>
        <button className="icon-button" type="button" aria-label="Refresh notifications" onClick={load}><RefreshCw size={16} /></button>
      </div>
      {error && <div className="directory-error" role="alert">{error}</div>}
      {loading ? <div className="empty-state" aria-live="polite">Loading notifications…</div> : data?.notifications?.length ? (
        <div className="notification-list">
          {data.notifications.map((item) => (
            <article className={`notification-card${item.is_read ? '' : ' is-unread'}`} key={item.id}>
              <span className="notification-card-icon"><Bell size={17} /></span>
              <div className="notification-card-copy"><strong>{item.title}</strong><p>{item.message}</p><time dateTime={item.created_at ?? undefined}>{displayTime(item.created_at)}</time></div>
              {!item.is_read && <button className="table-link-button" type="button" disabled={busyId === item.id} onClick={() => readOne(item.id)}>Mark read</button>}
              {item.is_read && <span className="notification-read-label">Read</span>}
            </article>
          ))}
        </div>
      ) : <div className="empty-state"><Bell size={24} /><strong>No notifications</strong><span>{filter === 'unread' ? 'You are all caught up.' : 'New account updates will appear here.'}</span></div>}
      {!!pagination?.total && <div className="notification-pagination"><span>Page {pagination.page} of {Math.max(pagination.totalPages, 1)} · {pagination.total} notifications</span><div><button className="icon-button" type="button" aria-label="Previous page" disabled={page <= 1 || loading} onClick={() => setPage((n) => n - 1)}><ChevronLeft size={17} /></button><button className="icon-button" type="button" aria-label="Next page" disabled={page >= pagination.totalPages || loading} onClick={() => setPage((n) => n + 1)}><ChevronRight size={17} /></button></div></div>}
    </section>
  )
}
