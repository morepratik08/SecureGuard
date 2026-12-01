import { Building2, CalendarDays, CircleHelp, ShieldCheck } from 'lucide-react'

export default function SettingsPage() {
  return (
    <section className="settings-page">
      <div className="directory-heading"><div><p className="eyebrow">ADMINISTRATION</p><h2>System settings</h2><p>Configuration currently supported by this SecureGuard installation.</p></div></div>
      <div className="settings-grid">
        <article className="settings-card"><span><Building2 size={19} /></span><div><h3>Organization profile</h3><p>Organization name, contact details, address and logo cannot be stored because the current database schema has no organization profile model.</p><strong className="settings-unavailable">Not configured</strong></div></article>
        <article className="settings-card"><span><CalendarDays size={19} /></span><div><h3>Application preferences</h3><p>Timezone, date format, currency and pagination preferences have no supported persisted settings record. No preference is applied to payroll, attendance, invoicing or other business calculations.</p><strong className="settings-unavailable">Not configurable</strong></div></article>
        <article className="settings-card"><span><ShieldCheck size={19} /></span><div><h3>Security configuration</h3><p>Authentication and authorization remain controlled by the backend configuration. This screen does not expose secrets or permit changes to security rules.</p><strong className="settings-available">Protected by backend policy</strong></div></article>
      </div>
      <div className="settings-note"><CircleHelp size={17} /><span>Persistent organization and application settings require an approved schema extension. No database changes were made for this module.</span></div>
    </section>
  )
}
