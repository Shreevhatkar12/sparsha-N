import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Pencil,
  Trash2,
  RefreshCw,
  Search,
  AlertTriangle,
} from 'lucide-react';
import { PageWrapper } from '../../components/layout/PageWrapper';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { LoadingSpinner } from '../../components/ui/LoadingSpinner';
import { ErrorMessage } from '../../components/ui/ErrorMessage';
import {
  assignHubAnimator,
  downloadHub,
  getHubDetail,
  getHubTable,
  listHubForms,
  syncHub,
  getGoogleInfo,
  requestHubDelete,
  rejectHubDelete,
  deleteHubEntry,
  addGoogleForm,
  updateHubSubmission,
  type HubDetail,
  type HubFilters,
  type HubForm,
  type HubTable,
} from '../../services/formHub.service';

// ----------------------------------------------------------------------
// FORMS HUB — Kobo / Google forms.
// Left: list of forms. Right: that form's entries as a question → answer
// table with month / date / animator filters, view-as-form, edit, and
// Excel download (all or selected). Admin sees everyone; everybody else
// sees only the entries that belong to them.
// ----------------------------------------------------------------------

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });

const SourceBadge: React.FC<{ source: string }> = ({ source }) => (
  <span
    className={`px-1.5 py-0.5 rounded text-[9px] font-black tracking-wider ${
      source === 'google' ? 'bg-emerald-100 text-emerald-700' : 'bg-sky-100 text-sky-700'
    }`}
  >
    {source === 'google' ? 'GOOGLE' : 'KOBO'}
  </span>
);

const READ_ONLY_TYPES = ['image', 'audio', 'video', 'file', 'geopoint', 'geotrace', 'geoshape', 'barcode', 'signature'];

export const FormsHubPage: React.FC = () => {
  const [forms, setForms] = useState<HubForm[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<HubForm | null>(null);

  const [filters, setFilters] = useState<HubFilters>({});
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState(1);
  const [table, setTable] = useState<HubTable | null>(null);
  const [tableLoading, setTableLoading] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [downloading, setDownloading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [gOpen, setGOpen] = useState(false);
  const [gEmail, setGEmail] = useState<string | null>(null);
  const [gName, setGName] = useState('');
  const [gSheet, setGSheet] = useState('');
  const [gLink, setGLink] = useState('');
  const [gBusy, setGBusy] = useState(false);
  const [gErr, setGErr] = useState<string | null>(null);

  const openGoogle = async () => {
    setGOpen(true);
    setGErr(null);
    try {
      setGEmail((await getGoogleInfo()).serviceAccountEmail);
    } catch {
      setGEmail(null);
    }
  };

  const saveGoogle = async () => {
    setGBusy(true);
    setGErr(null);
    try {
      const r = await addGoogleForm({ name: gName, sheetUrl: gSheet, fillLink: gLink });
      setGOpen(false);
      setGName('');
      setGSheet('');
      setGLink('');
      setNotice(`Google form added: ${r.entries} entries, ${r.questions} questions.`);
      await loadForms();
    } catch (e: any) {
      setGErr(e?.response?.data?.message || e?.response?.data?.error || 'Could not add the form.');
    } finally {
      setGBusy(false);
    }
  };

  const handleDelete = async (r: { id: string; deleteRequested: boolean }) => {
    try {
      if (isAdmin) {
        const ok = window.confirm(
          r.deleteRequested
            ? 'Accept the delete request? This entry will be deleted from the app AND from Kobo / Google Sheet.'
            : 'Delete this entry from the app AND from Kobo / Google Sheet? This cannot be undone.',
        );
        if (!ok) return;
        await deleteHubEntry(r.id);
        setNotice('Entry deleted.');
      } else {
        if (!window.confirm('Send a delete request to the admin?')) return;
        await requestHubDelete(r.id);
        setNotice('Delete request sent to admin.');
      }
      await loadForms();
      await loadTable();
    } catch (e: any) {
      setNotice(e?.response?.data?.message || e?.response?.data?.error || 'Could not complete. Please try again.');
    }
  };

  const handleReject = async (id: string) => {
    try {
      await rejectHubDelete(id);
      await loadTable();
    } catch {
      setNotice('Could not reject. Please try again.');
    }
  };

  const [detailId, setDetailId] = useState<string | null>(null);
  const [startEditing, setStartEditing] = useState(false);

  const isAdmin = table?.isAdmin ?? false;

  const loadForms = useCallback(async () => {
    try {
      const list = await listHubForms();
      setForms(list);
      setSelected((cur) => (cur ? list.find((f) => f.id === cur.id) ?? list[0] ?? null : list[0] ?? null));
    } catch {
      setError('Failed to load forms.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadForms();
  }, [loadForms]);

  const loadTable = useCallback(async () => {
    if (!selected) return;
    setTableLoading(true);
    try {
      setTable(await getHubTable(selected.id, filters, page));
      setChecked(new Set());
    } catch {
      setError('Failed to load entries.');
    } finally {
      setTableLoading(false);
    }
  }, [selected, filters, page]);

  useEffect(() => {
    void loadTable();
  }, [loadTable]);

  // debounce the search box
  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((f) => (f.q === (searchText || undefined) ? f : { ...f, q: searchText || undefined }));
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchText]);

  const setFilter = (patch: Partial<HubFilters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(1);
  };
  const clearFilters = () => {
    setFilters({});
    setSearchText('');
    setPage(1);
  };
  const pickForm = (f: HubForm) => {
    setSelected(f);
    setTable(null);
    clearFilters();
    setDetailId(null);
  };

  const handleSync = async () => {
    setSyncing(true);
    setNotice(null);
    try {
      const r = await syncHub();
      if (!r.success) {
        setNotice(r.message || 'Sync failed.');
        return;
      }
      setNotice(`Sync done: ${r.newSubmissions} new entries from ${r.forms} forms.`);
      await loadForms();
      await loadTable();
    } catch {
      setNotice('Sync failed. Please try again.');
    } finally {
      setSyncing(false);
    }
  };

  const handleDownload = async (onlySelected: boolean) => {
    if (!selected) return;
    setDownloading(true);
    try {
      await downloadHub(selected.id, filters, onlySelected ? Array.from(checked) : undefined);
    } catch {
      setNotice('Download failed.');
    } finally {
      setDownloading(false);
    }
  };

  const allOnPage = table?.rows.length ? table.rows.every((r) => checked.has(r.id)) : false;
  const toggleAll = () => {
    if (!table) return;
    setChecked((cur) => {
      const next = new Set(cur);
      if (allOnPage) table.rows.forEach((r) => next.delete(r.id));
      else table.rows.forEach((r) => next.add(r.id));
      return next;
    });
  };
  const hasFilters = Object.values(filters).some(Boolean);

  // ── entry view / edit ──
  if (detailId) {
    return (
      <PageWrapper
        title={selected?.name ?? 'Entry'}
        actions={
          <Button variant="secondary" size="sm" onClick={() => setDetailId(null)}>
            <ArrowLeft size={16} className="mr-2" />
            Back
          </Button>
        }
      >
        <EntryView
          id={detailId}
          startEditing={startEditing}
          onChanged={() => {
            void loadTable();
            void loadForms();
          }}
        />
      </PageWrapper>
    );
  }

  return (
    <PageWrapper
      title="Forms"
      actions={
        isAdmin ? (
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={openGoogle}>
              + Add Google Form
            </Button>
            <Button variant="secondary" size="sm" onClick={handleSync} isLoading={syncing}>
              <RefreshCw size={16} className={`mr-2 ${syncing ? 'animate-spin' : ''}`} />
              Sync Kobo / Google
            </Button>
          </div>
        ) : undefined
      }
    >
      {gOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl w-full max-w-md p-5 space-y-3">
            <h3 className="text-lg font-semibold">Add Google Form</h3>
            <p className="text-xs text-gray-600">
              1) Open the form's Responses Google Sheet → Share → add this email as <b>Editor</b>:
            </p>
            <div className="flex gap-2 items-center">
              <code className="flex-1 text-xs bg-gray-100 rounded px-2 py-1 break-all">{gEmail || 'Google not configured'}</code>
              {gEmail && (
                <button className="text-xs text-blue-600" onClick={() => navigator.clipboard?.writeText(gEmail)}>
                  Copy
                </button>
              )}
            </div>
            <input className="w-full border rounded px-3 py-2 text-sm" placeholder="Form name" value={gName} onChange={(e) => setGName(e.target.value)} />
            <input className="w-full border rounded px-3 py-2 text-sm" placeholder="Responses Sheet link" value={gSheet} onChange={(e) => setGSheet(e.target.value)} />
            <input className="w-full border rounded px-3 py-2 text-sm" placeholder="Form fill link (forms.gle/...)" value={gLink} onChange={(e) => setGLink(e.target.value)} />
            {gErr && <p className="text-sm text-red-600">{gErr}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setGOpen(false)}>Cancel</Button>
              <Button size="sm" onClick={saveGoogle} isLoading={gBusy}>Add</Button>
            </div>
          </div>
        </div>
      )}
      {notice && (
        <div className="mb-4 rounded-lg bg-sky-50 border border-sky-100 text-sky-800 text-sm px-3 py-2">{notice}</div>
      )}
      {loading ? (
        <LoadingSpinner />
      ) : error && !forms.length ? (
        <ErrorMessage message={error} />
      ) : forms.length === 0 ? (
        <Card>
          <p className="text-sm text-neutral-500">
            No Kobo / Google forms yet. {isAdmin ? 'Click "Sync Kobo" to bring your Kobo forms.' : 'Ask an admin to add forms.'}
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)] gap-6 items-start">
          {/* ── left: forms ── */}
          <div className="lg:hidden">
            <select
              className="w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm font-semibold"
              value={selected?.id ?? ''}
              onChange={(e) => {
                const f = forms.find((x) => x.id === e.target.value);
                if (f) pickForm(f);
              }}
            >
              {forms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} ({f.count})
                </option>
              ))}
            </select>
          </div>
          <Card className="hidden lg:block border-none shadow-sm p-2">
            <p className="px-3 pt-2 pb-1 text-[10px] font-black uppercase tracking-wider text-neutral-400">
              Forms · {forms.length}
            </p>
            <ul className="max-h-[70vh] overflow-y-auto">
              {forms.map((f) => {
                const on = selected?.id === f.id;
                return (
                  <li key={f.id}>
                    <div
                      className={`flex items-start gap-2 rounded-lg px-3 py-2.5 cursor-pointer ${
                        on ? 'bg-brand-50 ring-1 ring-brand-200' : 'hover:bg-neutral-50'
                      }`}
                      onClick={() => pickForm(f)}
                    >
                      <div className="min-w-0 flex-1">
                        <p className={`text-[13px] leading-snug font-semibold break-words ${on ? 'text-brand-700' : 'text-neutral-800'}`}>
                          {f.name}
                        </p>
                        <div className="flex items-center gap-2 mt-1">
                          <SourceBadge source={f.source} />
                          <span className="text-[11px] text-neutral-500">
                            {f.count} entries{f.thisMonth ? ` · ${f.thisMonth} this month` : ''}
                          </span>
                        </div>
                      </div>
                      {f.fillLink && (
                        <a
                          href={f.fillLink}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          title="Open form link"
                          className="mt-0.5 text-neutral-400 hover:text-brand-700"
                        >
                          <ExternalLink size={14} />
                        </a>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>

          {/* ── right: data ── */}
          <div className="min-w-0">
            {selected && (
              <Card className="border-none shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-base font-bold text-neutral-900 break-words">{selected.name}</h2>
                      <SourceBadge source={selected.source} />
                    </div>
                    <p className="text-xs text-neutral-500 mt-1">
                      <span className="font-bold text-neutral-800">{table?.total ?? selected.count}</span>{' '}
                      {isAdmin ? 'entries' : 'entries filled by you'}
                      {hasFilters ? ' (filtered)' : ''} · {selected.thisMonth} this month
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {selected.fillLink && (
                      <a href={selected.fillLink} target="_blank" rel="noreferrer">
                        <Button size="sm" type="button">
                          <Pencil size={14} className="mr-2" />
                          Fill Form
                        </Button>
                      </a>
                    )}
                    <Button
                      variant="secondary"
                      size="sm"
                      type="button"
                      onClick={() => handleDownload(false)}
                      isLoading={downloading}
                      title="Download all (current filters)"
                    >
                      <Download size={14} className="mr-2" />
                      Download all
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      type="button"
                      disabled={checked.size === 0}
                      onClick={() => handleDownload(true)}
                      title="Download only the ticked rows"
                    >
                      <FileSpreadsheet size={14} className="mr-2" />
                      Selected ({checked.size})
                    </Button>
                  </div>
                </div>

                {/* filters */}
                <div className="flex flex-wrap items-end gap-3 mb-4">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                    Month
                    <input
                      type="month"
                      className="block mt-1 rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-sm text-neutral-800 normal-case tracking-normal font-medium"
                      value={filters.month ?? ''}
                      onChange={(e) => setFilter({ month: e.target.value || undefined, from: undefined, to: undefined })}
                    />
                  </label>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                    From
                    <input
                      type="date"
                      className="block mt-1 rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-sm text-neutral-800 normal-case tracking-normal font-medium"
                      value={filters.from ?? ''}
                      onChange={(e) => setFilter({ from: e.target.value || undefined, month: undefined })}
                    />
                  </label>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                    To
                    <input
                      type="date"
                      className="block mt-1 rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-sm text-neutral-800 normal-case tracking-normal font-medium"
                      value={filters.to ?? ''}
                      onChange={(e) => setFilter({ to: e.target.value || undefined, month: undefined })}
                    />
                  </label>
                  {isAdmin && (
                    <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                      Animator
                      <select
                        className="block mt-1 rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-sm text-neutral-800 normal-case tracking-normal font-medium"
                        value={filters.animator ?? ''}
                        onChange={(e) => setFilter({ animator: e.target.value || undefined })}
                      >
                        <option value="">All animators</option>
                        {table?.animators.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} ({a.count})
                          </option>
                        ))}
                        {!!table?.unmatched && <option value="unmatched">Not matched ({table.unmatched})</option>}
                      </select>
                    </label>
                  )}
                  {isAdmin && !!table?.deleteRequests && (
                    <Button
                      variant={filters.requests ? 'primary' : 'secondary'}
                      size="sm"
                      type="button"
                      onClick={() => setFilter({ requests: filters.requests ? undefined : '1' })}
                    >
                      Delete requests ({table.deleteRequests})
                    </Button>
                  )}
                  <label className="flex-1 min-w-[160px] text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                    Search
                    <div className="relative mt-1">
                      <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400" />
                      <input
                        className="w-full rounded-lg border border-neutral-200 bg-white pl-8 pr-2 py-1.5 text-sm text-neutral-800 normal-case tracking-normal font-medium"
                        placeholder="Search any answer…"
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                      />
                    </div>
                  </label>
                  {hasFilters && (
                    <Button variant="ghost" size="sm" type="button" onClick={clearFilters}>
                      Clear
                    </Button>
                  )}
                </div>

                {/* table */}
                {tableLoading && !table ? (
                  <LoadingSpinner />
                ) : !table || table.rows.length === 0 ? (
                  <p className="text-sm text-neutral-400 py-10 text-center">
                    {hasFilters ? 'No entries match these filters.' : 'No entries yet.'}
                  </p>
                ) : (
                  <>
                    <div className={`overflow-x-auto rounded-lg border border-neutral-100 ${tableLoading ? 'opacity-60' : ''}`}>
                      <table className="min-w-full text-sm">
                        <thead className="bg-neutral-50 text-left">
                          <tr>
                            <th className="px-3 py-2 w-9">
                              <input type="checkbox" checked={allOnPage} onChange={toggleAll} aria-label="Select all on page" />
                            </th>
                            <th className="px-2 py-2 w-[110px]" />
                            <th className="px-3 py-2 font-bold text-xs text-neutral-600 whitespace-nowrap">Submitted</th>
                            <th className="px-3 py-2 font-bold text-xs text-neutral-600 whitespace-nowrap">Animator</th>
                            {table.columns.map((c) => (
                              <th key={c.key} className="px-3 py-2 font-bold text-xs text-neutral-600 min-w-[160px] max-w-[260px]" title={c.label}>
                                <span className="line-clamp-2 break-words">{c.label}</span>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {table.rows.map((r) => (
                            <tr key={r.id} className="border-t border-neutral-100 hover:bg-neutral-50/60">
                              <td className="px-3 py-2">
                                <input
                                  type="checkbox"
                                  checked={checked.has(r.id)}
                                  onChange={() =>
                                    setChecked((cur) => {
                                      const n = new Set(cur);
                                      if (n.has(r.id)) n.delete(r.id);
                                      else n.add(r.id);
                                      return n;
                                    })
                                  }
                                />
                              </td>
                              <td className="px-2 py-2 whitespace-nowrap">
                                <button
                                  type="button"
                                  title="View"
                                  className="p-1.5 rounded text-sky-600 hover:bg-sky-50"
                                  onClick={() => {
                                    setStartEditing(false);
                                    setDetailId(r.id);
                                  }}
                                >
                                  <Eye size={16} />
                                </button>
                                <button
                                  type="button"
                                  title="Edit"
                                  className="p-1.5 rounded text-brand-700 hover:bg-brand-50"
                                  onClick={() => {
                                    setStartEditing(true);
                                    setDetailId(r.id);
                                  }}
                                >
                                  <Pencil size={16} />
                                </button>
                                {isAdmin || !r.deleteRequested ? (
                                  <button
                                    type="button"
                                    title={isAdmin ? (r.deleteRequested ? 'Accept delete request' : 'Delete') : 'Request delete'}
                                    className="p-1.5 rounded text-red-600 hover:bg-red-50"
                                    onClick={() => void handleDelete(r)}
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                ) : null}
                                {isAdmin && r.deleteRequested && (
                                  <button
                                    type="button"
                                    title="Reject delete request"
                                    className="px-1.5 py-1 rounded text-[10px] font-bold text-neutral-600 hover:bg-neutral-100"
                                    onClick={() => void handleReject(r.id)}
                                  >
                                    Reject
                                  </button>
                                )}
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap text-neutral-700">
                                {fmt(r.submittedAt)}
                                {r.deleteRequested && (
                                  <span className="ml-2 rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-600">
                                    {isAdmin ? 'Delete requested' : 'Delete pending'}
                                  </span>
                                )}
                                {r.syncStatus === 'failed' || r.syncStatus === 'pending' ? (
                                  <span title="Edit not yet in Kobo — will retry" className="ml-1 text-amber-600">
                                    ●
                                  </span>
                                ) : null}
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                <span className={r.animatorMatched ? 'text-neutral-800' : 'text-amber-600'}>
                                  {r.animatorName || '—'}
                                </span>
                              </td>
                              {table.columns.map((c) => (
                                <td key={c.key} className="px-3 py-2 text-neutral-700 min-w-[160px] max-w-[260px]">
                                  <span className="line-clamp-3 break-words">{r.answers[c.key] || ''}</span>
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex items-center justify-between mt-3">
                      <p className="text-xs text-neutral-500">
                        Page {table.page} of {table.totalPages} · {table.total} results
                      </p>
                      <div className="flex gap-2">
                        <Button variant="ghost" size="sm" type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                          <ChevronLeft size={16} /> Prev
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          type="button"
                          disabled={page >= table.totalPages}
                          onClick={() => setPage((p) => p + 1)}
                        >
                          Next <ChevronRight size={16} />
                        </Button>
                      </div>
                    </div>
                  </>
                )}
              </Card>
            )}
          </div>
        </div>
      )}
    </PageWrapper>
  );
};

// ----------------------------------------------------------------------
// One entry, shown like the filled form. Edit saves in the app and in Kobo.
// ----------------------------------------------------------------------
const EntryView: React.FC<{ id: string; startEditing: boolean; onChanged: () => void }> = ({ id, startEditing, onChanged }) => {
  const [d, setD] = useState<HubDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(startEditing);
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const x = await getHubDetail(id);
      setD(x);
      setDraft(x.values);
    } catch {
      setErr('Could not open this entry.');
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const r = await updateHubSubmission(id, draft);
      if (r.changed === 0) setMsg({ ok: true, text: 'Nothing changed.' });
      else if (r.syncStatus === 'failed')
        setMsg({ ok: false, text: `Saved in the app, but Kobo did not accept it yet (${r.error ?? 'will retry automatically'}).` });
      else setMsg({ ok: true, text: r.syncStatus === 'synced' ? 'Saved in the app and in Kobo.' : 'Saved.' });
      setEditing(false);
      await load();
      onChanged();
    } catch {
      setMsg({ ok: false, text: 'Save failed. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  const assign = async (userId: string) => {
    await assignHubAnimator(id, userId || null);
    await load();
    onChanged();
  };

  const view = useMemo(() => d, [d]);
  if (err) return <ErrorMessage message={err} />;
  if (!view) return <LoadingSpinner />;

  return (
    <Card className="border-none shadow-sm max-w-3xl">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div>
          <h2 className="text-base font-bold text-neutral-900 break-words">{view.formName}</h2>
          <p className="text-xs text-neutral-500 mt-1">
            Submitted {fmt(view.submittedAt)} · Animator: <b className="text-neutral-800">{view.animatorName || '—'}</b>
          </p>
          {view.syncStatus === 'synced' && (
            <p className="text-[11px] text-emerald-600 mt-1 flex items-center gap-1">
              <CheckCircle2 size={12} /> Same data in app and Kobo
            </p>
          )}
          {(view.syncStatus === 'pending' || view.syncStatus === 'failed') && (
            <p className="text-[11px] text-amber-600 mt-1 flex items-center gap-1">
              <AlertTriangle size={12} /> Edit saved in app, not yet in Kobo (auto-retry every 15 min)
            </p>
          )}
        </div>
        {!editing ? (
          <Button size="sm" onClick={() => setEditing(true)}>
            <Pencil size={14} className="mr-2" />
            Edit
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setEditing(false);
                setDraft(view.values);
              }}
            >
              Cancel
            </Button>
            <Button size="sm" onClick={save} isLoading={saving}>
              Save
            </Button>
          </div>
        )}
      </div>

      {msg && (
        <div className={`mb-4 rounded-lg text-sm px-3 py-2 ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>
          {msg.text}
        </div>
      )}

      {view.isAdmin && (
        <div className="mb-5 rounded-lg bg-neutral-50 border border-neutral-100 p-3">
          <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
            This entry belongs to (animator)
            <select
              className="block mt-1 w-full max-w-sm rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-sm text-neutral-800 normal-case tracking-normal font-medium"
              value={view.animatorUserId ?? ''}
              onChange={(e) => void assign(e.target.value)}
            >
              <option value="">— Not matched —</option>
              {view.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      <dl className="space-y-4">
        {view.columns.map((c) => {
          const ro = READ_ONLY_TYPES.includes(c.type);
          const val = draft[c.key];
          return (
            <div key={c.key}>
              <dt className="text-[12px] font-bold text-neutral-600 mb-1 break-words">{c.label}</dt>
              <dd>
                {!editing || ro ? (
                  <p className="text-sm text-neutral-900 break-words whitespace-pre-wrap rounded-lg bg-neutral-50 px-3 py-2 min-h-[38px]">
                    {view.shown[c.key] || <span className="text-neutral-300">—</span>}
                  </p>
                ) : c.type === 'select_one' && c.choices ? (
                  <select
                    className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm"
                    value={String(val ?? '')}
                    onChange={(e) => setDraft((p) => ({ ...p, [c.key]: e.target.value }))}
                  >
                    <option value="">—</option>
                    {c.choices.map((ch) => (
                      <option key={ch.name} value={ch.name}>
                        {ch.label}
                      </option>
                    ))}
                  </select>
                ) : c.type === 'select_multiple' && c.choices ? (
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    {c.choices.map((ch) => {
                      const arr = Array.isArray(val) ? (val as string[]) : [];
                      return (
                        <label key={ch.name} className="flex items-center gap-1.5 text-sm">
                          <input
                            type="checkbox"
                            checked={arr.includes(ch.name)}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                [c.key]: e.target.checked ? [...arr, ch.name] : arr.filter((x) => x !== ch.name),
                              }))
                            }
                          />
                          {ch.label}
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <input
                    className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm"
                    type={c.type === 'integer' || c.type === 'decimal' ? 'number' : c.type === 'date' ? 'date' : 'text'}
                    value={String(val ?? '')}
                    onChange={(e) => setDraft((p) => ({ ...p, [c.key]: e.target.value }))}
                  />
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </Card>
  );
};
