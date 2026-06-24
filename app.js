/* ═══════════════════════════════════════════
   VRCLANS.ORG — app.js
   Supabase-powered VR clan hub
═══════════════════════════════════════════ */

// ── SUPABASE INIT ──
const SUPABASE_URL = 'https://bsfzcmxqiyjwzfbieblf.supabase.co';
const SUPABASE_KEY = 'sb_publishable_K107mofim0xiQ5jyCW90DQ_FGPByCzL';
const { createClient } = supabase;
const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

// ── GLOBAL STATE ──
let currentUser = null;
let currentUserProfile = null;
let myClan = null;
let allClans = [];
let reportTarget = null;

// ── INIT ──
document.addEventListener('DOMContentLoaded', async () => {
  await initAuth();
  loadHomeStats();
  loadFeaturedClans();

  // Handle Supabase auth redirect (Discord OAuth callback)
  const hash = window.location.hash;
  if (hash && hash.includes('access_token')) {
    const { data: { session }, error } = await sb.auth.getSession();
    if (session) {
      await onLogin(session.user);
    }
    window.location.hash = '';
  }
});

// ── AUTH ──
async function initAuth() {
  const { data: { session } } = await sb.auth.getSession();
  if (session?.user) {
    await onLogin(session.user);
  }

  sb.auth.onAuthStateChange(async (event, session) => {
    if (event === 'SIGNED_IN' && session?.user) {
      await onLogin(session.user);
    } else if (event === 'SIGNED_OUT') {
      onLogout();
    }
  });
}

async function onLogin(user) {
  currentUser = user;
  await ensureUserProfile(user);
  updateNavForUser(user);
}

function onLogout() {
  currentUser = null;
  currentUserProfile = null;
  myClan = null;
  updateNavForGuest();
}

async function ensureUserProfile(user) {
  const { data } = await sb.from('user_profiles').select('*').eq('id', user.id).single();

  if (!data) {
    const meta = user.user_metadata || {};
    const profile = {
      id: user.id,
      username: meta.full_name || meta.name || meta.user_name || user.email?.split('@')[0] || 'VRPlayer',
      avatar_url: meta.avatar_url || meta.picture || '',
      discord_username: meta.user_name || meta.preferred_username || '',
      bio: '',
      created_at: new Date().toISOString()
    };
    const { data: newProfile } = await sb.from('user_profiles').insert(profile).select().single();
    currentUserProfile = newProfile || profile;
  } else {
    currentUserProfile = data;
  }
}

function updateNavForUser(user) {
  const meta = user.user_metadata || {};
  const avatar = meta.avatar_url || meta.picture || '';
  const name = currentUserProfile?.username || meta.full_name || 'Player';

  document.getElementById('navActions').innerHTML = `
    <div class="nav-user">
      ${avatar ? `<img src="${avatar}" class="nav-avatar" alt="${name}" />` : `<div class="nav-avatar" style="display:flex;align-items:center;justify-content:center;font-size:.9rem;">👤</div>`}
      <span class="nav-username">${name}</span>
    </div>
    <button class="btn btn-primary btn-sm" onclick="requireAuth(() => showPage('dashboard'))">Dashboard</button>
  `;
}

function updateNavForGuest() {
  document.getElementById('navActions').innerHTML = `
    <button class="btn btn-ghost" onclick="showPage('login')">Sign In</button>
    <button class="btn btn-primary" onclick="showPage('login')">Join Free</button>
  `;
}

async function loginWithDiscord() {
  const btn = document.getElementById('discordLoginBtn');
  btn.textContent = 'Connecting...';
  btn.disabled = true;

  const { error } = await sb.auth.signInWithOAuth({
    provider: 'discord',
    options: { redirectTo: window.location.origin + window.location.pathname }
  });

  if (error) {
    showMessage('authMessage', 'Error: ' + error.message, 'error');
    btn.innerHTML = `<svg width="20" height="20" viewBox="0 0 71 55" fill="none"><g clip-path="url(#a)"><path d="M60.1 4.9A58.5 58.5 0 0 0 45.5.4a40.8 40.8 0 0 0-1.8 3.7 54.1 54.1 0 0 0-16.2 0A40 40 0 0 0 25.7.4 58.4 58.4 0 0 0 11 4.9C1.6 18.8-1 32.3.3 45.7a59 59 0 0 0 18 9.1 44.4 44.4 0 0 0 3.8-6.2 38.3 38.3 0 0 1-6-2.9l1.5-1.1a42.1 42.1 0 0 0 36 0l1.5 1.1a38.4 38.4 0 0 1-6 2.9 44.2 44.2 0 0 0 3.8 6.2 58.8 58.8 0 0 0 18-9.1C72 30.4 68.2 17 60.1 4.9ZM23.7 37.8c-3.5 0-6.4-3.2-6.4-7.2s2.8-7.2 6.4-7.2c3.5 0 6.4 3.2 6.3 7.2 0 4-2.8 7.2-6.3 7.2Zm23.6 0c-3.5 0-6.4-3.2-6.4-7.2s2.8-7.2 6.4-7.2c3.5 0 6.4 3.2 6.3 7.2 0 4-2.8 7.2-6.3 7.2Z" fill="currentColor"/></g><defs><clipPath id="a"><path fill="#fff" d="M0 0h71v55H0z"/></clipPath></defs></svg> Continue with Discord`;
    btn.disabled = false;
  }
}

async function logout() {
  await sb.auth.signOut();
  showPage('home');
  showToast('Signed out successfully');
}

function requireAuth(callback) {
  if (currentUser) {
    callback();
  } else {
    showPage('login');
  }
}

// ── PAGE ROUTING ──
function showPage(page) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const target = document.getElementById(`page-${page}`);
  if (target) {
    target.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (page === 'browse') loadBrowseClans();
  if (page === 'dashboard') loadDashboard();
  if (page === 'admin' && currentUser) loadAdmin();
}

// ── HOME ──
async function loadHomeStats() {
  try {
    const { count: clanCount } = await sb.from('clans').select('*', { count: 'exact', head: true });
    const { count: memberCount } = await sb.from('clan_members').select('*', { count: 'exact', head: true });

    const statClans = document.getElementById('stat-clans');
    const statMembers = document.getElementById('stat-members');
    if (statClans) statClans.querySelector('.stat-num').textContent = clanCount || '0';
    if (statMembers) statMembers.querySelector('.stat-num').textContent = memberCount || '0';
  } catch (e) { /* silent */ }
}

async function loadFeaturedClans() {
  const container = document.getElementById('featuredClans');
  if (!container) return;

  try {
    const { data: clans } = await sb
      .from('clans')
      .select('*, clan_members(count)')
      .eq('is_public', true)
      .order('created_at', { ascending: false })
      .limit(3);

    if (!clans || !clans.length) {
      container.innerHTML = '<p class="empty-state" style="grid-column:1/-1;padding:40px;text-align:center;color:var(--text-muted);">No clans yet. Be the first to create one!</p>';
      return;
    }

    container.innerHTML = clans.map(c => clanCardHTML(c)).join('');
  } catch (e) {
    container.innerHTML = '<p style="color:var(--text-muted);padding:20px;">Could not load clans.</p>';
  }
}

function filterAndBrowse(game) {
  showPage('browse');
  setTimeout(() => {
    const gameFilter = document.getElementById('gameFilter');
    if (gameFilter) {
      gameFilter.value = game;
      filterClans();
    }
  }, 100);
}

// ── BROWSE ──
async function loadBrowseClans() {
  const container = document.getElementById('browseClans');
  if (!container) return;

  container.innerHTML = Array(6).fill('<div class="skeleton-card"></div>').join('');

  try {
    const { data: clans } = await sb
      .from('clans')
      .select('*, clan_members(count)')
      .eq('is_public', true)
      .order('created_at', { ascending: false });

    allClans = clans || [];
    renderClanGrid(allClans);
  } catch (e) {
    container.innerHTML = '<p style="color:var(--text-muted);padding:20px;">Could not load clans.</p>';
  }
}

function filterClans() {
  const search = (document.getElementById('clanSearch')?.value || '').toLowerCase();
  const game = document.getElementById('gameFilter')?.value || '';
  const size = document.getElementById('sizeFilter')?.value || '';

  const filtered = allClans.filter(c => {
    const nameMatch = !search || c.name.toLowerCase().includes(search) || (c.description || '').toLowerCase().includes(search);
    const gameMatch = !game || c.game === game;
    const count = c.clan_members?.[0]?.count || 0;
    const sizeMatch = !size ||
      (size === 'small' && count <= 10) ||
      (size === 'medium' && count > 10 && count <= 30) ||
      (size === 'large' && count > 30);
    return nameMatch && gameMatch && sizeMatch;
  });

  renderClanGrid(filtered);
  document.getElementById('noClanResults').style.display = filtered.length ? 'none' : 'block';
}

function renderClanGrid(clans) {
  const container = document.getElementById('browseClans');
  if (!container) return;
  container.innerHTML = clans.length ? clans.map(c => clanCardHTML(c)).join('') : '';
}

function clanCardHTML(clan) {
  const count = clan.clan_members?.[0]?.count || 0;
  const gameBadge = gameBadgeClass(clan.game);
  const bannerStyle = clan.banner_url
    ? `style="background:url('${clan.banner_url}') center/cover"`
    : '';
  const logoContent = clan.logo_url
    ? `<img src="${clan.logo_url}" alt="${clan.name}" />`
    : `<span>${clan.name.charAt(0)}</span>`;

  return `
    <div class="clan-card" onclick="showClanProfile('${clan.id}')">
      <div class="clan-card-banner" ${bannerStyle}>
        <div class="clan-card-banner-overlay"></div>
        <div class="clan-card-logo">${logoContent}</div>
      </div>
      <div class="clan-card-body">
        <div class="clan-card-name">${escHtml(clan.name)}${clan.tag ? ` <span style="color:var(--text-muted);font-weight:500;">[${escHtml(clan.tag)}]</span>` : ''}</div>
        ${clan.tagline ? `<div class="clan-card-tagline">${escHtml(clan.tagline)}</div>` : ''}
        <div class="clan-card-meta">
          <span class="badge ${gameBadge}">${escHtml(clan.game || 'Multi')}</span>
          ${clan.region ? `<span class="badge">${escHtml(clan.region)}</span>` : ''}
        </div>
      </div>
      <div class="clan-card-footer">
        <span class="clan-member-count">👥 ${count} member${count !== 1 ? 's' : ''}</span>
        <span class="btn btn-sm btn-outline">View →</span>
      </div>
    </div>
  `;
}

function gameBadgeClass(game) {
  if (!game) return 'badge-multi';
  if (game === 'VAIL VR') return 'badge-vail';
  if (game === 'Breachers') return 'badge-breach';
  return 'badge-multi';
}

// ── CLAN PROFILE ──
async function showClanProfile(clanId) {
  showPage('clan');
  const container = document.getElementById('clanProfileContent');
  container.innerHTML = '<div style="text-align:center;padding:80px 20px;color:var(--text-muted);">Loading...</div>';

  try {
    const { data: clan } = await sb.from('clans').select('*').eq('id', clanId).single();
    const { data: members } = await sb
      .from('clan_members')
      .select('*, user_profiles(*)')
      .eq('clan_id', clanId)
      .order('joined_at', { ascending: true });

    if (!clan) { container.innerHTML = '<div style="text-align:center;padding:80px;">Clan not found.</div>'; return; }

    const memberCount = members?.length || 0;
    const gameBadge = gameBadgeClass(clan.game);

    let joinBtn = '';
    if (currentUser) {
      const isMember = members?.some(m => m.user_id === currentUser.id);
      const isOwner = clan.owner_id === currentUser.id;
      if (isOwner) joinBtn = '<span class="badge badge-owner">Your Clan</span>';
      else if (isMember) joinBtn = '<span class="badge badge-member">Member</span>';
      else joinBtn = `<button class="btn btn-primary" onclick="applyToClan('${clan.id}')">Apply to Join</button>`;
    } else {
      joinBtn = `<button class="btn btn-primary" onclick="showPage('login')">Sign In to Join</button>`;
    }

    const membersHTML = (members || []).slice(0, 10).map(m => {
      const p = m.user_profiles;
      const avatar = p?.avatar_url ? `<img src="${p.avatar_url}" alt="${p?.username || '?'}" />` : '👤';
      const roleClass = m.role === 'owner' ? 'badge-owner' : m.role === 'moderator' ? 'badge-mod' : 'badge-member';
      return `
        <div class="member-row">
          <div class="member-avatar">${avatar}</div>
          <div class="member-name">${escHtml(p?.username || 'Unknown')}</div>
          <span class="badge ${roleClass} member-role-badge">${m.role || 'member'}</span>
        </div>
      `;
    }).join('');

    container.innerHTML = `
      <div class="clan-profile-banner">
        ${clan.banner_url ? `<img src="${clan.banner_url}" alt="${clan.name} banner" />` : ''}
        <div class="clan-profile-banner-overlay"></div>
      </div>
      <div class="clan-profile-content">
        <div class="clan-profile-header">
          <div class="clan-profile-logo">
            ${clan.logo_url ? `<img src="${clan.logo_url}" alt="${clan.name}" />` : clan.name.charAt(0)}
          </div>
          <div class="clan-profile-info">
            <div class="clan-profile-name">${escHtml(clan.name)}${clan.tag ? ` <span style="color:var(--text-muted);font-size:1.2rem;">[${escHtml(clan.tag)}]</span>` : ''}</div>
            ${clan.tagline ? `<div class="clan-profile-tagline">${escHtml(clan.tagline)}</div>` : ''}
            <div class="clan-profile-badges">
              <span class="badge ${gameBadge}">${escHtml(clan.game || 'Multi')}</span>
              ${clan.region ? `<span class="badge">${escHtml(clan.region)}</span>` : ''}
              <span class="badge">👥 ${memberCount} members</span>
            </div>
          </div>
          <div class="clan-profile-actions">
            ${joinBtn}
            <button class="btn btn-ghost btn-sm" onclick="openReportModal('clan', '${clan.id}')">⚑ Report</button>
          </div>
        </div>

        <div class="clan-profile-grid">
          <div>
            ${clan.description ? `
              <div class="clan-section-card">
                <h3>About</h3>
                <p style="color:var(--text-secondary);line-height:1.7;">${escHtml(clan.description)}</p>
              </div>
            ` : ''}
            <div class="clan-section-card">
              <h3>Roster (${memberCount})</h3>
              ${membersHTML || '<p style="color:var(--text-muted);font-size:.9rem;">No members yet.</p>'}
              ${memberCount > 10 ? `<p style="color:var(--text-muted);font-size:.82rem;margin-top:12px;">+${memberCount - 10} more members</p>` : ''}
            </div>
          </div>
          <div>
            <div class="clan-section-card">
              <h3>Info</h3>
              <div class="clan-stat-row"><span class="clan-stat-label">Game</span><span class="clan-stat-value">${escHtml(clan.game || '—')}</span></div>
              <div class="clan-stat-row"><span class="clan-stat-label">Region</span><span class="clan-stat-value">${escHtml(clan.region || '—')}</span></div>
              <div class="clan-stat-row"><span class="clan-stat-label">Members</span><span class="clan-stat-value">${memberCount}</span></div>
              <div class="clan-stat-row"><span class="clan-stat-label">Founded</span><span class="clan-stat-value">${formatDate(clan.created_at)}</span></div>
            </div>
          </div>
        </div>
        <div style="padding-bottom:60px;"></div>
      </div>
    `;
  } catch (e) {
    container.innerHTML = '<div style="text-align:center;padding:80px;">Error loading clan.</div>';
  }
}

async function applyToClan(clanId) {
  if (!currentUser) { showPage('login'); return; }

  try {
    // Check existing request
    const { data: existing } = await sb
      .from('clan_join_requests')
      .select('id, status')
      .eq('clan_id', clanId)
      .eq('user_id', currentUser.id)
      .single();

    if (existing) {
      showToast(`Already ${existing.status === 'pending' ? 'applied — awaiting approval' : existing.status}`, 'error');
      return;
    }

    await sb.from('clan_join_requests').insert({
      clan_id: clanId,
      user_id: currentUser.id,
      status: 'pending',
      created_at: new Date().toISOString()
    });

    showToast('Application sent! The clan leader will review it.', 'success');
    showClanProfile(clanId);
  } catch (e) {
    showToast('Could not apply: ' + e.message, 'error');
  }
}

// ── DASHBOARD ──
async function loadDashboard() {
  if (!currentUser) { showPage('login'); return; }

  const welcomeEl = document.getElementById('dashWelcome');
  if (welcomeEl) welcomeEl.textContent = `Welcome back, ${currentUserProfile?.username || 'Player'}`;

  // Load owned clan
  const { data: ownedClan } = await sb.from('clans').select('*').eq('owner_id', currentUser.id).single();

  if (ownedClan) {
    myClan = ownedClan;
    document.getElementById('noClanState').style.display = 'none';
    document.getElementById('myClanSection').style.display = 'block';
    document.getElementById('joinedClansSection').style.display = 'none';
    document.getElementById('createClanBtn').style.display = 'none';
    loadDashOverview();
    loadDashMembers();
    loadDashRequests();
    loadDashSettings();
  } else {
    // Check joined clans
    const { data: memberships } = await sb
      .from('clan_members')
      .select('*, clans(*)')
      .eq('user_id', currentUser.id)
      .neq('role', 'owner');

    if (memberships && memberships.length) {
      document.getElementById('noClanState').style.display = 'none';
      document.getElementById('myClanSection').style.display = 'none';
      document.getElementById('joinedClansSection').style.display = 'block';

      const list = document.getElementById('joinedClansList');
      list.innerHTML = memberships.map(m => m.clans ? clanCardHTML(m.clans) : '').join('');
    } else {
      document.getElementById('noClanState').style.display = 'block';
      document.getElementById('myClanSection').style.display = 'none';
      document.getElementById('joinedClansSection').style.display = 'none';
    }
  }
}

async function loadDashOverview() {
  if (!myClan) return;
  const { data: members } = await sb.from('clan_members').select('*').eq('clan_id', myClan.id);
  const { data: requests } = await sb.from('clan_join_requests').select('*').eq('clan_id', myClan.id).eq('status', 'pending');

  const memberCount = members?.length || 0;
  const reqCount = requests?.length || 0;

  document.getElementById('requestCount').textContent = reqCount;

  document.getElementById('dashOverviewContent').innerHTML = `
    <div class="dash-stat-card">
      <div class="dash-stat-num">${memberCount}</div>
      <div class="dash-stat-label">Total Members</div>
    </div>
    <div class="dash-stat-card">
      <div class="dash-stat-num">${reqCount}</div>
      <div class="dash-stat-label">Pending Requests</div>
    </div>
    <div class="dash-stat-card card" style="border:1px solid var(--border);padding:24px;">
      <div style="margin-bottom:8px;font-weight:600;">${escHtml(myClan.name)}</div>
      <div style="color:var(--text-secondary);font-size:.85rem;">${escHtml(myClan.game || 'Multi')} · ${escHtml(myClan.region || '—')}</div>
      <button class="btn btn-outline btn-sm" style="margin-top:14px;" onclick="showClanProfile('${myClan.id}')">View Public Page →</button>
    </div>
  `;
}

async function loadDashMembers() {
  if (!myClan) return;
  const { data: members } = await sb
    .from('clan_members')
    .select('*, user_profiles(*)')
    .eq('clan_id', myClan.id)
    .order('joined_at', { ascending: true });

  const list = document.getElementById('dashMembersList');
  if (!members?.length) {
    list.innerHTML = '<p style="color:var(--text-muted);">No members yet.</p>';
    return;
  }

  list.innerHTML = members.map(m => {
    const p = m.user_profiles;
    const avatar = p?.avatar_url ? `<img src="${p.avatar_url}" alt="${p?.username}" />` : '👤';
    const isOwner = m.role === 'owner';
    return `
      <div class="member-manage-row">
        <div class="member-avatar">${avatar}</div>
        <div style="flex:1;">
          <div class="member-name">${escHtml(p?.username || 'Unknown')}</div>
          <div style="font-size:.78rem;color:var(--text-muted);">${m.role || 'member'}</div>
        </div>
        <div class="member-manage-actions">
          ${!isOwner ? `
            ${m.role !== 'moderator'
              ? `<button class="btn-sm-success" onclick="updateMemberRole('${m.id}', 'moderator')">Make Mod</button>`
              : `<button class="btn-sm-danger" onclick="updateMemberRole('${m.id}', 'member')">Demote</button>`
            }
            <button class="btn-sm-danger" onclick="kickMember('${m.id}', '${escHtml(p?.username || 'member')}')">Kick</button>
          ` : '<span class="badge badge-owner">Owner</span>'}
        </div>
      </div>
    `;
  }).join('');
}

async function updateMemberRole(memberId, newRole) {
  await sb.from('clan_members').update({ role: newRole }).eq('id', memberId);
  showToast(`Member updated to ${newRole}`, 'success');
  loadDashMembers();
}

async function kickMember(memberId, username) {
  if (!confirm(`Kick ${username} from the clan?`)) return;
  await sb.from('clan_members').delete().eq('id', memberId);
  showToast(`${username} has been removed`, 'success');
  loadDashMembers();
  loadDashOverview();
}

async function loadDashRequests() {
  if (!myClan) return;
  const { data: requests } = await sb
    .from('clan_join_requests')
    .select('*, user_profiles(*)')
    .eq('clan_id', myClan.id)
    .eq('status', 'pending')
    .order('created_at', { ascending: false });

  document.getElementById('requestCount').textContent = requests?.length || 0;

  const list = document.getElementById('dashRequestsList');
  if (!requests?.length) {
    list.innerHTML = '<div class="empty-state"><div class="empty-icon">📭</div><h3>No pending requests</h3><p>When players apply to join your clan, they will appear here.</p></div>';
    return;
  }

  list.innerHTML = requests.map(r => {
    const p = r.user_profiles;
    const avatar = p?.avatar_url ? `<img src="${p.avatar_url}" alt="${p?.username}" />` : '👤';
    return `
      <div class="request-card">
        <div class="member-avatar">${avatar}</div>
        <div class="request-info">
          <div class="request-name">${escHtml(p?.username || 'Unknown')}</div>
          <div class="request-time">${formatDate(r.created_at)}</div>
        </div>
        <div class="request-actions">
          <button class="btn-sm-success" onclick="handleRequest('${r.id}', '${r.user_id}', 'accepted')">Accept</button>
          <button class="btn-sm-danger" onclick="handleRequest('${r.id}', '${r.user_id}', 'denied')">Deny</button>
        </div>
      </div>
    `;
  }).join('');
}

async function handleRequest(requestId, userId, action) {
  if (!myClan) return;

  await sb.from('clan_join_requests').update({ status: action }).eq('id', requestId);

  if (action === 'accepted') {
    await sb.from('clan_members').insert({
      clan_id: myClan.id,
      user_id: userId,
      role: 'member',
      joined_at: new Date().toISOString()
    });
    showToast('Member accepted!', 'success');
  } else {
    showToast('Request denied.');
  }

  loadDashRequests();
  loadDashOverview();
  loadDashMembers();
}

function loadDashSettings() {
  if (!myClan) return;

  document.getElementById('dashSettingsForm').innerHTML = `
    <div class="form-section-title">Clan Info</div>
    <div class="form-group">
      <label>Clan Name</label>
      <input type="text" id="editClanName" class="form-input" value="${escHtml(myClan.name)}" maxlength="40" />
    </div>
    <div class="form-group">
      <label>Tag</label>
      <input type="text" id="editClanTag" class="form-input" value="${escHtml(myClan.tag || '')}" maxlength="6" />
    </div>
    <div class="form-group">
      <label>Tagline</label>
      <input type="text" id="editClanTagline" class="form-input" value="${escHtml(myClan.tagline || '')}" maxlength="80" />
    </div>
    <div class="form-group">
      <label>Description</label>
      <textarea id="editClanDesc" class="form-textarea" rows="4">${escHtml(myClan.description || '')}</textarea>
    </div>
    <div class="form-group">
      <label>Primary Game</label>
      <select id="editClanGame" class="form-select">
        <option value="VAIL VR" ${myClan.game === 'VAIL VR' ? 'selected' : ''}>VAIL VR</option>
        <option value="Breachers" ${myClan.game === 'Breachers' ? 'selected' : ''}>Breachers</option>
        <option value="Multi" ${myClan.game === 'Multi' ? 'selected' : ''}>Multi-Game</option>
      </select>
    </div>
    <div class="form-group">
      <label>Region</label>
      <select id="editClanRegion" class="form-select">
        <option value="NA" ${myClan.region === 'NA' ? 'selected' : ''}>North America</option>
        <option value="EU" ${myClan.region === 'EU' ? 'selected' : ''}>Europe</option>
        <option value="APAC" ${myClan.region === 'APAC' ? 'selected' : ''}>Asia Pacific</option>
        <option value="Global" ${myClan.region === 'Global' ? 'selected' : ''}>Global</option>
      </select>
    </div>

    <div class="form-section-title" style="margin-top:28px;">Banner & Logo</div>
    <div class="form-group">
      <label>Banner Image</label>
      <div class="upload-zone" onclick="document.getElementById('bannerUpload').click()">
        <p>📁 Click to upload banner (recommended: 1200×300)</p>
        <input type="file" id="bannerUpload" accept="image/*" onchange="uploadClanAsset('banner', this)" />
      </div>
      ${myClan.banner_url ? `<img src="${myClan.banner_url}" style="margin-top:10px;border-radius:8px;max-height:80px;border:1px solid var(--border);" />` : ''}
    </div>
    <div class="form-group">
      <label>Clan Logo</label>
      <div class="upload-zone" onclick="document.getElementById('logoUpload').click()">
        <p>📁 Click to upload logo (square, min 100×100)</p>
        <input type="file" id="logoUpload" accept="image/*" onchange="uploadClanAsset('logo', this)" />
      </div>
      ${myClan.logo_url ? `<img src="${myClan.logo_url}" style="margin-top:10px;border-radius:8px;max-height:60px;border:1px solid var(--border);" />` : ''}
    </div>

    <div id="settingsMsg"></div>
    <div style="display:flex;gap:10px;margin-top:8px;">
      <button class="btn btn-primary" onclick="saveClanSettings()">Save Changes</button>
      <button class="btn btn-ghost btn-danger" onclick="confirmDeleteClan()" style="margin-left:auto;color:var(--danger);border-color:rgba(239,68,68,.3);">Delete Clan</button>
    </div>
  `;
}

async function saveClanSettings() {
  if (!myClan) return;

  const updates = {
    name: document.getElementById('editClanName').value.trim(),
    tag: document.getElementById('editClanTag').value.trim().toUpperCase(),
    tagline: document.getElementById('editClanTagline').value.trim(),
    description: document.getElementById('editClanDesc').value.trim(),
    game: document.getElementById('editClanGame').value,
    region: document.getElementById('editClanRegion').value,
    updated_at: new Date().toISOString()
  };

  if (!updates.name) { showMessage('settingsMsg', 'Clan name is required.', 'error'); return; }

  const { error } = await sb.from('clans').update(updates).eq('id', myClan.id);
  if (error) { showMessage('settingsMsg', error.message, 'error'); return; }

  myClan = { ...myClan, ...updates };
  showMessage('settingsMsg', 'Clan updated successfully!', 'success');
  showToast('Changes saved!', 'success');
}

async function uploadClanAsset(type, inputEl) {
  if (!myClan || !currentUser) return;
  const file = inputEl.files[0];
  if (!file) return;

  showToast('Uploading...');

  const ext = file.name.split('.').pop();
  const path = `clans/${myClan.id}/${type}.${ext}`;

  const { error: uploadErr } = await sb.storage.from('uploads').upload(path, file, { upsert: true });
  if (uploadErr) { showToast('Upload failed: ' + uploadErr.message, 'error'); return; }

  const { data: { publicUrl } } = sb.storage.from('uploads').getPublicUrl(path);

  const field = type === 'banner' ? 'banner_url' : 'logo_url';
  await sb.from('clans').update({ [field]: publicUrl }).eq('id', myClan.id);
  myClan[field] = publicUrl;

  showToast(`${type.charAt(0).toUpperCase() + type.slice(1)} uploaded!`, 'success');
  loadDashSettings();
}

async function confirmDeleteClan() {
  if (!confirm(`Delete "${myClan?.name}"? This cannot be undone.`)) return;
  if (!confirm('Are you absolutely sure? All members and requests will be removed.')) return;

  await sb.from('clan_join_requests').delete().eq('clan_id', myClan.id);
  await sb.from('clan_members').delete().eq('clan_id', myClan.id);
  await sb.from('clans').delete().eq('id', myClan.id);

  myClan = null;
  showToast('Clan deleted.', 'success');
  showPage('home');
}

// ── CREATE CLAN ──
async function createClan() {
  if (!currentUser) { showPage('login'); return; }

  const name = document.getElementById('newClanName').value.trim();
  const tag = document.getElementById('newClanTag').value.trim().toUpperCase();
  const tagline = document.getElementById('newClanTagline').value.trim();
  const description = document.getElementById('newClanDesc').value.trim();
  const game = document.getElementById('newClanGame').value;
  const region = document.getElementById('newClanRegion').value;

  if (!name) { showMessage('createClanError', 'Clan name is required.', 'error'); return; }

  // Check if user already owns a clan
  const { data: existingOwned } = await sb.from('clans').select('id').eq('owner_id', currentUser.id).single();
  if (existingOwned) { showMessage('createClanError', 'You already own a clan.', 'error'); return; }

  const clan = {
    name, tag, tagline, description, game, region,
    owner_id: currentUser.id,
    is_public: true,
    created_at: new Date().toISOString()
  };

  const { data: newClan, error } = await sb.from('clans').insert(clan).select().single();
  if (error) { showMessage('createClanError', error.message, 'error'); return; }

  // Add owner as member
  await sb.from('clan_members').insert({
    clan_id: newClan.id,
    user_id: currentUser.id,
    role: 'owner',
    joined_at: new Date().toISOString()
  });

  closeAllModals();
  showToast('Clan created!', 'success');
  myClan = newClan;
  showPage('dashboard');
  loadDashboard();
}

// ── DASHBOARD TAB SWITCHING ──
function switchDashTab(tabId, btn) {
  document.querySelectorAll('.dash-tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.dash-panel').forEach(p => p.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById(`tab-${tabId}`).classList.add('active');

  if (tabId === 'members') loadDashMembers();
  if (tabId === 'requests') loadDashRequests();
}

// ── ADMIN ──
async function loadAdmin() {
  // Basic admin check — in production, use row-level security roles
  const { data: reports } = await sb.from('reports').select('*').order('created_at', { ascending: false }).limit(20);
  const { data: recentClans } = await sb.from('clans').select('*').order('created_at', { ascending: false }).limit(10);

  const reportsEl = document.getElementById('adminReports');
  if (reportsEl) {
    reportsEl.innerHTML = reports?.length ? reports.map(r => `
      <div class="report-item">
        <div class="report-item-header">
          <span class="report-reason">${escHtml(r.reason || 'Unknown')}</span>
          <span class="report-date">${formatDate(r.created_at)}</span>
        </div>
        ${r.details ? `<div class="report-detail">${escHtml(r.details)}</div>` : ''}
        <button class="btn-sm-danger" style="margin-top:8px;" onclick="dismissReport('${r.id}')">Dismiss</button>
      </div>
    `).join('') : '<p style="color:var(--text-muted);">No reports.</p>';
  }

  const clansEl = document.getElementById('adminClans');
  if (clansEl) {
    clansEl.innerHTML = recentClans?.map(c => `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-bottom:1px solid var(--border);">
        <span style="font-weight:600;">${escHtml(c.name)}</span>
        <div style="display:flex;gap:8px;align-items:center;">
          <span class="badge">${escHtml(c.game || 'Multi')}</span>
          <button class="btn-sm-danger" onclick="adminDeleteClan('${c.id}', '${escHtml(c.name)}')">Delete</button>
        </div>
      </div>
    `).join('') || '<p style="color:var(--text-muted);">No clans.</p>';
  }
}

async function dismissReport(reportId) {
  await sb.from('reports').delete().eq('id', reportId);
  showToast('Report dismissed');
  loadAdmin();
}

async function adminDeleteClan(clanId, name) {
  if (!confirm(`Delete clan "${name}"?`)) return;
  await sb.from('clan_members').delete().eq('clan_id', clanId);
  await sb.from('clan_join_requests').delete().eq('clan_id', clanId);
  await sb.from('clans').delete().eq('id', clanId);
  showToast('Clan deleted', 'success');
  loadAdmin();
}

// ── REPORTS ──
function openReportModal(type, targetId) {
  reportTarget = { type, id: targetId };
  openModal('reportModal');
}

async function submitReport() {
  if (!currentUser) { showPage('login'); return; }
  if (!reportTarget) return;

  const reason = document.getElementById('reportReason').value;
  const details = document.getElementById('reportDetails').value.trim();

  await sb.from('reports').insert({
    reporter_id: currentUser.id,
    target_type: reportTarget.type,
    target_id: reportTarget.id,
    reason, details,
    created_at: new Date().toISOString()
  });

  closeAllModals();
  reportTarget = null;
  showToast('Report submitted. Thank you.', 'success');
}

// ── MODALS ──
function openModal(id) {
  document.getElementById('modalOverlay').classList.add('open');
  document.getElementById(id).classList.add('open');
}

function closeAllModals() {
  document.getElementById('modalOverlay').classList.remove('open');
  document.querySelectorAll('.modal').forEach(m => m.classList.remove('open'));
}

// ── MOBILE NAV ──
function toggleMobileMenu() {
  const menu = document.getElementById('mobileMenu');
  menu.classList.toggle('open');
}

// ── TOAST ──
let toastTimer;
function showToast(msg, type = '') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 3200);
}

// ── HELPERS ──
function showMessage(elId, msg, type) {
  const el = document.getElementById(elId);
  if (!el) return;
  el.textContent = msg;
  el.className = type === 'error' ? 'error-msg' : 'success-msg';
}

function formatDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ── KEYBOARD ESC ──
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeAllModals();
});

// ── SCROLL NAV SHADOW ──
window.addEventListener('scroll', () => {
  const navbar = document.getElementById('navbar');
  if (navbar) {
    navbar.style.boxShadow = window.scrollY > 20 ? '0 4px 32px rgba(0,0,0,.5)' : '';
  }
}, { passive: true });
