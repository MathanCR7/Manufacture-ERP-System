import React, { useState, useEffect, useCallback } from 'react';
import {
  MessageSquareHeart, Heart, MessageCircle, Pin, Send, Plus, Trash2,
  BarChart2, Cake, Award, Briefcase, Eye,
} from 'lucide-react';
import { api } from '@/lib/axios';
import useAuthStore from '@/app/store/authStore';
import {
  HrmPageHeader, HrmUnderlineTabs, HrmStatusBadge, HrmAvatar, HrmModal, HrmEmptyState,
} from '../components/HrmUI';
import { fmtDateDisplay, toastSuccess, toastError, extractErrMsg } from '../utils/hrmUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { FeedViewsModal } from '../components/HrmFeedsSection';

export default function HrmEngagementPage() {
  const user = useAuthStore((s) => s.user);
  const isAdmin = user?.role === 'MAIN_MASTER';

  const [tab, setTab] = useState('feeds'); // feeds | polls | celebrations | jobs
  const [announcements, setAnnouncements] = useState([]);
  const [polls, setPolls] = useState([]);
  const [celebrations, setCelebrations] = useState({ birthdays: [], anniversaries: [] });
  const [jobs, setJobs] = useState([]);
  const [commentDrafts, setCommentDrafts] = useState({});

  const [postForm, setPostForm] = useState({ title: '', content: '', category: 'ANNOUNCEMENT', isPinned: false });
  const [showPollModal, setShowPollModal] = useState(false);
  const [pollForm, setPollForm] = useState({ question: '', optionsText: '', isAnonymous: false });
  const [showJobModal, setShowJobModal] = useState(false);
  const [jobForm, setJobForm] = useState({ title: '', department: 'Production', location: 'Main Plant', openPositions: 1, experienceRange: '', salaryRange: '', description: '' });
  const [viewsTarget, setViewsTarget] = useState(null);

  const loadAll = useCallback(async () => {
    try {
      const [aRes, pRes, cRes, jRes] = await Promise.allSettled([
        api.get('/hrm/announcements'),
        api.get('/hrm/polls'),
        api.get('/hrm/celebrations'),
        api.get('/hrm/jobs'),
      ]);
      if (aRes.status === 'fulfilled') setAnnouncements(aRes.value.data || []);
      if (pRes.status === 'fulfilled') setPolls(pRes.value.data || []);
      if (cRes.status === 'fulfilled') setCelebrations(cRes.value.data || { birthdays: [], anniversaries: [] });
      if (jRes.status === 'fulfilled') setJobs(jRes.value.data || []);
    } catch (err) {
      toastError('Failed to load engagement data', extractErrMsg(err));
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreatePost = async (e) => {
    e.preventDefault();
    if (!postForm.title.trim() || !postForm.content.trim()) return;
    try {
      await api.post('/hrm/announcements', postForm);
      setPostForm({ title: '', content: '', category: 'ANNOUNCEMENT', isPinned: false });
      toastSuccess('Announcement published');
      loadAll();
    } catch (err) {
      toastError('Post failed', extractErrMsg(err));
    }
  };

  const handleLike = async (id) => {
    try {
      await api.post(`/hrm/announcements/${id}/like`, {});
      loadAll();
    } catch (err) {
      toastError('Could not like post', extractErrMsg(err));
    }
  };

  const handleComment = async (id) => {
    const text = (commentDrafts[id] || '').trim();
    if (!text) return;
    try {
      await api.post(`/hrm/announcements/${id}/comments`, { text });
      setCommentDrafts((p) => ({ ...p, [id]: '' }));
      loadAll();
    } catch (err) {
      toastError('Comment failed', extractErrMsg(err));
    }
  };

  const handleDeletePost = async (id) => {
    try {
      await api.delete(`/hrm/announcements/${id}`);
      toastSuccess('Post deleted');
      loadAll();
    } catch (err) {
      toastError('Delete failed', extractErrMsg(err));
    }
  };

  const handleCreatePoll = async (e) => {
    e.preventDefault();
    const options = pollForm.optionsText.split('\n').map((s) => s.trim()).filter(Boolean);
    try {
      await api.post('/hrm/polls', { question: pollForm.question, options, isAnonymous: pollForm.isAnonymous });
      setShowPollModal(false);
      setPollForm({ question: '', optionsText: '', isAnonymous: false });
      toastSuccess('Poll created');
      loadAll();
    } catch (err) {
      toastError('Poll failed', extractErrMsg(err));
    }
  };

  const handleVote = async (pollId, optionId) => {
    try {
      await api.post(`/hrm/polls/${pollId}/vote`, { optionId });
      toastSuccess('Vote recorded');
      loadAll();
    } catch (err) {
      toastError('Vote failed', extractErrMsg(err));
    }
  };

  const handleCreateJob = async (e) => {
    e.preventDefault();
    try {
      await api.post('/hrm/jobs', jobForm);
      setShowJobModal(false);
      setJobForm({ title: '', department: 'Production', location: 'Main Plant', openPositions: 1, experienceRange: '', salaryRange: '', description: '' });
      toastSuccess('Job opening published');
      loadAll();
    } catch (err) {
      toastError('Save failed', extractErrMsg(err));
    }
  };

  const inputCls = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-800 dark:text-white';

  return (
    <div className="space-y-5">
      <HrmPageHeader
        icon={MessageSquareHeart}
        title="Employee Engagement"
        badge="HRM"
        subtitle="Company feeds, recognition, live polls, celebrations & internal job openings."
        rightContent={
          isAdmin && (
            <>
              <button onClick={() => setShowPollModal(true)} className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-bold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300 cursor-pointer transition">
                <BarChart2 className="h-3.5 w-3.5" /> New Poll
              </button>
              <button onClick={() => setShowJobModal(true)} className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-blue-600 px-3.5 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer transition">
                <Plus className="h-3.5 w-3.5" /> Post Job
              </button>
            </>
          )
        }
      />

      <HrmUnderlineTabs
        tabs={[
          { value: 'feeds', label: 'Feeds & Announcements', count: announcements.length },
          { value: 'polls', label: 'Polls & Surveys', count: polls.length },
          { value: 'celebrations', label: 'Celebrations', count: (celebrations.birthdays?.length || 0) + (celebrations.anniversaries?.length || 0) },
          { value: 'jobs', label: 'Open Jobs', count: jobs.length },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'feeds' && (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-5 items-start">
          <div className="space-y-4">
            {isAdmin && (
            <form onSubmit={handleCreatePost} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-3">
              <div className="flex flex-wrap gap-2">
                <input
                  value={postForm.title}
                  onChange={(e) => setPostForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="Headline / Announcement title..."
                  className="flex-1 min-w-[200px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <SearchableSelect value={postForm.category} onChange={(e) => setPostForm((p) => ({ ...p, category: e.target.value }))} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800 dark:text-white">
                  {['ANNOUNCEMENT', 'RECOGNITION', 'EVENT', 'POLICY', 'FEED'].map((c) => <option key={c} value={c}>{c}</option>)}
                </SearchableSelect>
              </div>
              <textarea
                rows={3}
                value={postForm.content}
                onChange={(e) => setPostForm((p) => ({ ...p, content: e.target.value }))}
                placeholder="Write a message to your workforce..."
                className={inputCls}
              />
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 cursor-pointer">
                  <input type="checkbox" checked={postForm.isPinned} onChange={(e) => setPostForm((p) => ({ ...p, isPinned: e.target.checked }))} />
                  <Pin className="h-3.5 w-3.5 text-amber-500" /> Pin to top
                </label>
                <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer">
                  <Send className="h-3.5 w-3.5" /> Publish
                </button>
              </div>
            </form>
            )}

            {announcements.map((a) => {
              const likes = Array.isArray(a.likes) ? a.likes : [];
              const comments = Array.isArray(a.comments) ? a.comments : [];
              const liked = likes.includes(user?.id);
              return (
                <div key={a.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        {a.isPinned && <Pin className="h-3.5 w-3.5 text-amber-500" />}
                        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">{a.title}</h3>
                        <HrmStatusBadge status="IN_PROGRESS" label={a.category} />
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">{a.authorName || 'HR Admin'} · {fmtDateDisplay(a.createdAt)}</p>
                    </div>
                    {isAdmin && (
                      <button onClick={() => handleDeletePost(a.id)} className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                    )}
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed">{a.content}</p>
                  <div className="flex items-center gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                    {isAdmin ? (
                      <button onClick={() => handleLike(a.id)} className={`inline-flex items-center gap-1.5 font-bold cursor-pointer ${liked ? 'text-rose-600' : 'text-slate-500 hover:text-rose-600'}`}>
                        <Heart className={`h-4 w-4 ${liked ? 'fill-rose-500' : ''}`} /> {likes.length}
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 font-bold text-slate-500">
                        <Heart className="h-4 w-4" /> {likes.length}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1.5 text-slate-500 font-semibold">
                      <MessageCircle className="h-4 w-4" /> {comments.length}
                    </span>
                    {(a.canSeeViews || isAdmin || a.authorId === user?.id) && (
                      <button
                        type="button"
                        onClick={() => setViewsTarget(a)}
                        className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300 cursor-pointer transition"
                      >
                        <Eye className="h-3.5 w-3.5" /> Views ({a.viewCount ?? 0})
                      </button>
                    )}
                  </div>
                  {comments.length > 0 && (
                    <div className="space-y-1.5 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
                      {comments.map((c) => (
                        <div key={c.id} className="text-[11px]">
                          <strong className="text-slate-800 dark:text-white">{c.userName}:</strong>{' '}
                          <span className="text-slate-600 dark:text-slate-300">{c.text}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {isAdmin && (
                  <div className="flex gap-2">
                    <input
                      value={commentDrafts[a.id] || ''}
                      onChange={(e) => setCommentDrafts((p) => ({ ...p, [a.id]: e.target.value }))}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleComment(a.id); } }}
                      placeholder="Write a comment..."
                      className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <button onClick={() => handleComment(a.id)} className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white dark:bg-indigo-600 cursor-pointer">Send</button>
                  </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Right sidebar: quick celebrations */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Cake className="h-4 w-4 text-pink-500" /> Upcoming Birthdays
            </h3>
            {(celebrations.birthdays || []).slice(0, 4).map((b) => (
              <div key={b.id} className="flex items-center gap-2.5 text-xs">
                <HrmAvatar name={b.name} photo={b.profilePhoto} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-slate-800 dark:text-white truncate">{b.name}</p>
                  <p className="text-[11px] text-slate-500">{b.daysAway === 0 ? 'Today!' : `In ${b.daysAway} day(s) · ${fmtDateDisplay(b.nextDate)}`}</p>
                </div>
              </div>
            ))}
            {(celebrations.birthdays || []).length === 0 && <p className="text-xs text-slate-400">No upcoming birthdays in 90 days.</p>}
          </div>
        </div>
      )}

      {tab === 'polls' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {polls.length === 0 ? (
            <div className="col-span-full">
              <HrmEmptyState icon={BarChart2} title="No active polls" description="Launch a quick pulse survey to gather team feedback." />
            </div>
          ) : polls.map((p) => (
            <div key={p.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">{p.question}</h3>
                {isAdmin && (
                  <button onClick={async () => { await api.delete(`/hrm/polls/${p.id}`); loadAll(); }} className="text-rose-500 p-1 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                )}
              </div>
              <div className="space-y-2">
                {(p.options || []).map((o) => {
                  const chosen = p.myVote === o.id;
                  return (
                    <button
                      key={o.id}
                      disabled={!isAdmin}
                      onClick={() => isAdmin && handleVote(p.id, o.id)}
                      className={`relative w-full overflow-hidden rounded-xl border p-2.5 text-left text-xs transition-all ${isAdmin ? 'cursor-pointer' : 'cursor-default'} ${chosen ? 'border-indigo-500 bg-indigo-50/40' : 'border-slate-200 dark:border-slate-700'}`}
                    >
                      <div className="absolute inset-y-0 left-0 bg-indigo-500/15 transition-all" style={{ width: `${o.percent}%` }} />
                      <div className="relative flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-800 dark:text-slate-100">{o.text}</span>
                        <span className="font-mono text-[11px] font-bold text-indigo-600">{o.percent}% ({o.votes})</span>
                      </div>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-400">{p.totalVotes} total vote(s)</p>
            </div>
          ))}
        </div>
      )}

      {tab === 'celebrations' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2"><Cake className="h-4 w-4 text-pink-500" /> Birthdays (Next 90 Days)</h3>
            {(celebrations.birthdays || []).length === 0 ? <p className="text-xs text-slate-400">No birthdays in next 90 days.</p> : (celebrations.birthdays || []).map((b) => (
              <div key={b.id} className="flex items-center justify-between rounded-xl border border-pink-100 bg-pink-50/40 p-3 dark:border-pink-500/20 dark:bg-pink-500/10">
                <div className="flex items-center gap-2.5"><HrmAvatar name={b.name} photo={b.profilePhoto} size="sm" /><div><p className="text-xs font-bold">{b.name}</p><p className="text-[11px] text-slate-500">{fmtDateDisplay(b.nextDate)}</p></div></div>
                <span className="rounded-full bg-pink-100 text-pink-700 px-2.5 py-0.5 text-[10px] font-bold">{b.daysAway === 0 ? 'Today!' : `${b.daysAway}d`}</span>
              </div>
            ))}
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2"><Award className="h-4 w-4 text-amber-500" /> Work Anniversaries</h3>
            {(celebrations.anniversaries || []).length === 0 ? <p className="text-xs text-slate-400">No anniversaries in next 90 days.</p> : (celebrations.anniversaries || []).map((a) => (
              <div key={a.id} className="flex items-center justify-between rounded-xl border border-amber-100 bg-amber-50/40 p-3 dark:border-amber-500/20 dark:bg-amber-500/10">
                <div className="flex items-center gap-2.5"><HrmAvatar name={a.name} photo={a.profilePhoto} size="sm" /><div><p className="text-xs font-bold">{a.name}</p><p className="text-[11px] text-slate-500">{a.years} year(s) · {fmtDateDisplay(a.nextDate)}</p></div></div>
                <span className="rounded-full bg-amber-100 text-amber-700 px-2.5 py-0.5 text-[10px] font-bold">{a.daysAway === 0 ? 'Today!' : `${a.daysAway}d`}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'jobs' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {jobs.length === 0 ? (
            <div className="col-span-full">
              <HrmEmptyState icon={Briefcase} title="No job openings posted" description="Publish internal hiring openings so staff can refer candidates." />
            </div>
          ) : jobs.map((j) => (
            <div key={j.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">{j.title}</h3>
                  <p className="text-xs text-indigo-600 dark:text-indigo-400 font-semibold">{j.department} · {j.location}</p>
                </div>
                <HrmStatusBadge status={j.status} />
              </div>
              <p className="text-xs text-slate-500">{j.openPositions} opening(s) {j.experienceRange ? `· ${j.experienceRange}` : ''} {j.salaryRange ? `· ${j.salaryRange}` : ''}</p>
              {j.description && <p className="text-xs text-slate-600 dark:text-slate-300">{j.description}</p>}
              {isAdmin && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-2">
                  <button onClick={async () => { await api.delete(`/hrm/jobs/${j.id}`); loadAll(); }} className="text-rose-500 text-xs font-bold cursor-pointer">Delete</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Feed / Holiday Views Modal */}
      <FeedViewsModal
        open={Boolean(viewsTarget)}
        onClose={() => setViewsTarget(null)}
        announcementId={viewsTarget?.id}
        title={viewsTarget?.title || 'Feed Views'}
      />

      {/* Poll Modal */}
      <HrmModal open={showPollModal} onClose={() => setShowPollModal(false)} title="Create Pulse Poll" maxWidth="max-w-md"
        footer={<><button onClick={() => setShowPollModal(false)} className="rounded-xl border px-4 py-2 text-xs font-bold cursor-pointer">Cancel</button><button onClick={handleCreatePoll} className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white cursor-pointer">Launch Poll</button></>}>
        <div className="space-y-3 text-xs">
          <div><label className="block font-bold mb-1">Question *</label><input className={inputCls} value={pollForm.question} onChange={(e) => setPollForm((p) => ({ ...p, question: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">Options (one per line) *</label><textarea rows={4} className={inputCls} value={pollForm.optionsText} onChange={(e) => setPollForm((p) => ({ ...p, optionsText: e.target.value }))} placeholder={'Option 1\nOption 2\nOption 3'} /></div>
        </div>
      </HrmModal>

      {/* Job Modal */}
      <HrmModal open={showJobModal} onClose={() => setShowJobModal(false)} title="Post Job Opening" maxWidth="max-w-lg"
        footer={<><button onClick={() => setShowJobModal(false)} className="rounded-xl border px-4 py-2 text-xs font-bold cursor-pointer">Cancel</button><button onClick={handleCreateJob} className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white cursor-pointer">Publish</button></>}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="sm:col-span-2"><label className="block font-bold mb-1">Job Title *</label><input className={inputCls} value={jobForm.title} onChange={(e) => setJobForm((p) => ({ ...p, title: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">Department</label><input className={inputCls} value={jobForm.department} onChange={(e) => setJobForm((p) => ({ ...p, department: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">Location</label><input className={inputCls} value={jobForm.location} onChange={(e) => setJobForm((p) => ({ ...p, location: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">Open Positions</label><input type="number" min="1" className={inputCls} value={jobForm.openPositions} onChange={(e) => setJobForm((p) => ({ ...p, openPositions: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">Experience</label><input className={inputCls} value={jobForm.experienceRange} onChange={(e) => setJobForm((p) => ({ ...p, experienceRange: e.target.value }))} placeholder="1-3 years" /></div>
          <div className="sm:col-span-2"><label className="block font-bold mb-1">Salary Range</label><input className={inputCls} value={jobForm.salaryRange} onChange={(e) => setJobForm((p) => ({ ...p, salaryRange: e.target.value }))} placeholder="₹20,000 - ₹35,000/mo" /></div>
          <div className="sm:col-span-2"><label className="block font-bold mb-1">Description</label><textarea rows={3} className={inputCls} value={jobForm.description} onChange={(e) => setJobForm((p) => ({ ...p, description: e.target.value }))} /></div>
        </div>
      </HrmModal>
    </div>
  );
}
