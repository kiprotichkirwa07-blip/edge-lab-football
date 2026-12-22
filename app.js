const grid = document.querySelector("#gamesGrid");
const leagueSelect = document.querySelector("#leagueSelect");
const leagueSearch = document.querySelector("#leagueSearch");
const dateInput = document.querySelector("#dateInput");
const gamesCount = document.querySelector("#gamesCount");
const gamesTitle = document.querySelector("#gamesTitle");
const analysisModal = document.querySelector("#analysisModal");
const settingsModal = document.querySelector("#settingsModal");
const toast = document.querySelector("#toast");
let fixtures = [];

dateInput.value = new Date().toISOString().slice(0, 10);

function escapeHtml(value) {
  return String(value ?? "").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2200);
}

async function apiGet(path) {
  const response = await fetch(path);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "Request failed");
  return payload;
}

async function loadLeagues() {
  try {
    const payload = await apiGet("/api/leagues");
    const leagues = payload.response || [];
    const unique = new Map();
    leagues.forEach((item) => {
      if (item.league?.id) unique.set(item.league.id, item.league.name);
    });
    leagueSelect.innerHTML = '<option value="">All leagues</option>';
    [...unique.entries()].sort((a,b) => a[1].localeCompare(b[1])).forEach(([id,name]) => {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = name;
      leagueSelect.appendChild(option);
    });
  } catch (error) {
    showToast(error.message);
  }
}

async function loadFixtures() {
  grid.innerHTML = '<div class="empty">Loading football fixtures...</div>';
  gamesCount.textContent = "Loading";
  try {
    const status = await apiGet("/api/status");
    if (!status.configured) {
      grid.innerHTML = '<div class="empty">Save an API-Football key in Settings to load leagues and matches.</div>';
      gamesCount.textContent = "Not configured";
      settingsModal.classList.add("open");
      return;
    }
    const params = new URLSearchParams();
    if (leagueSelect.value) params.set("league", leagueSelect.value);
    if (dateInput.value) params.set("date", dateInput.value);
    const payload = await apiGet(`/api/fixtures?${params}`);
    fixtures = payload.response || [];
    renderFixtures();
  } catch (error) {
    grid.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
    gamesCount.textContent = "Unavailable";
  }
}

function renderFixtures() {
  const search = leagueSearch.value.trim().toLowerCase();
  const filtered = fixtures.filter((fixture) => {
    if (!search) return true;
    return `${fixture.league.name} ${fixture.teams.home.name} ${fixture.teams.away.name}`.toLowerCase().includes(search);
  });
  gamesCount.textContent = `${filtered.length} match${filtered.length === 1 ? "" : "es"}`;
  gamesTitle.textContent = leagueSelect.options[leagueSelect.selectedIndex]?.text || "Games";
  grid.innerHTML = "";
  if (!filtered.length) {
    grid.innerHTML = '<div class="empty">No matches found for this league, date, or search.</div>';
    return;
  }

  filtered.forEach((fixture) => {
    const card = document.createElement("article");
    card.className = "game";
    const time = new Date(fixture.fixture.date).toLocaleString([], { weekday:"short", month:"short", day:"numeric", hour:"numeric", minute:"2-digit" });
    card.innerHTML = `
      <div class="game-meta">${escapeHtml(fixture.league.country)} · ${escapeHtml(fixture.league.name)} · ${escapeHtml(time)}</div>
      <div class="teams">
        <div class="team">${escapeHtml(fixture.teams.home.name)}</div>
        <div class="vs">${fixture.goals.home ?? ""}${fixture.goals.home == null ? "VS" : " - "}${fixture.goals.away ?? ""}</div>
        <div class="team">${escapeHtml(fixture.teams.away.name)}</div>
      </div>
      <div class="status">${escapeHtml(fixture.fixture.status.long)}</div>
      <div class="game-actions" style="margin-top:10px">
        <button class="btn btn-primary" data-analyze="${fixture.fixture.id}">Full analysis</button>
      </div>`;
    grid.appendChild(card);
  });
}

grid.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-analyze]");
  if (!button) return;
  const fixtureId = button.dataset.analyze;
  analysisModal.classList.add("open");
  document.querySelector("#analysisBody").innerHTML = '<div class="empty">Loading team history and head-to-head...</div>';
  try {
    const data = await apiGet(`/api/analysis?fixture=${fixtureId}`);
    renderAnalysis(data);
  } catch (error) {
    document.querySelector("#analysisBody").innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
  }
});

function renderAnalysis(data) {
  const fixture = data.fixture;
  const prediction = data.predictions?.response?.[0] || {};
  const h2h = data.h2h?.response || [];
  const homeHistory = data.homeHistory?.response || [];
  const awayHistory = data.awayHistory?.response || [];
  const completedHomeHistory = homeHistory
    .filter((game) => game.fixture.status.short === "FT")
    .sort((a,b) => new Date(b.fixture.date) - new Date(a.fixture.date));
  const completedAwayHistory = awayHistory
    .filter((game) => game.fixture.status.short === "FT")
    .sort((a,b) => new Date(b.fixture.date) - new Date(a.fixture.date));
  const recentH2H = h2h
    .filter((game) => game.fixture.status.short === "FT")
    .sort((a,b) => new Date(b.fixture.date) - new Date(a.fixture.date));
  const homeTeam = fixture.teams.home;
  const awayTeam = fixture.teams.away;
  document.querySelector("#analysisTitle").textContent = `${homeTeam.name} vs ${awayTeam.name}`;
  const advice = prediction.predictions?.advice || prediction.predictions?.winner || "No outcome estimate available";
  const winChance = prediction.predictions?.percent;
  const chanceText = winChance ? `${winChance.home || "-"} / ${winChance.draw || "-"} / ${winChance.away || "-"}` : "Unavailable";

  document.querySelector("#analysisBody").innerHTML = `
    <div class="summary">
      <div class="metric"><span>Likely outcome</span><strong>${escapeHtml(advice)}</strong></div>
      <div class="metric"><span>Home / Draw / Away</span><strong>${escapeHtml(chanceText)}</strong></div>
      <div class="metric"><span>Head-to-head games</span><strong>${h2h.length}</strong></div>
    </div>
    <h3>Recent head-to-head history</h3>
    <div class="h2h">
      ${recentH2H.length ? recentH2H.slice(0,12).map((game) => `
        <div class="h2h-row">
          <span>${escapeHtml(game.teams.home.name)}</span>
          <strong>${game.goals.home ?? "-"} : ${game.goals.away ?? "-"}</strong>
          <span class="right">${escapeHtml(game.teams.away.name)}</span>
          <span>${new Date(game.fixture.date).toLocaleDateString()}</span>
        </div>`).join("") : '<div class="empty">No head-to-head history available.</div>'}
    </div>
    <h3>${escapeHtml(homeTeam.name)} recent matches</h3>
    <div class="h2h">
      ${completedHomeHistory.length ? completedHomeHistory.slice(0,10).map((game) => `
        <div class="h2h-row">
          <span>${escapeHtml(game.teams.home.name)}</span>
          <strong>${game.goals.home ?? "-"} : ${game.goals.away ?? "-"}</strong>
          <span class="right">${escapeHtml(game.teams.away.name)}</span>
          <span>${new Date(game.fixture.date).toLocaleDateString()}</span>
        </div>`).join("") : '<div class="empty">No recent home-team history available.</div>'}
    </div>
    <h3>${escapeHtml(awayTeam.name)} recent matches</h3>
    <div class="h2h">
      ${completedAwayHistory.length ? completedAwayHistory.slice(0,10).map((game) => `
        <div class="h2h-row">
          <span>${escapeHtml(game.teams.home.name)}</span>
          <strong>${game.goals.home ?? "-"} : ${game.goals.away ?? "-"}</strong>
          <span class="right">${escapeHtml(game.teams.away.name)}</span>
          <span>${new Date(game.fixture.date).toLocaleDateString()}</span>
        </div>`).join("") : '<div class="empty">No recent away-team history available.</div>'}
    </div>
  `;
}

document.querySelector("#loadBtn").addEventListener("click", loadFixtures);
document.querySelector("#refreshBtn").addEventListener("click", loadFixtures);
leagueSearch.addEventListener("input", renderFixtures);
leagueSelect.addEventListener("change", loadFixtures);

document.querySelector("#settingsLink").addEventListener("click", (event) => {
  event.preventDefault();
  settingsModal.classList.add("open");
});
document.querySelector("#closeSettings").addEventListener("click", () => settingsModal.classList.remove("open"));
document.querySelector("#closeAnalysis").addEventListener("click", () => analysisModal.classList.remove("open"));
document.querySelector("#saveApiKey").addEventListener("click", async () => {
  const key = document.querySelector("#apiKeyInput").value.trim();
  if (!key) { showToast("Enter your API key."); return; }
  try {
    const response = await fetch("/api/config", { method:"POST", headers:{ "Content-Type":"application/json" }, body:JSON.stringify({ apiFootballKey:key }) });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Could not save key");
    document.querySelector("#apiKeyInput").value = "";
    settingsModal.classList.remove("open");
    await loadLeagues();
    await loadFixtures();
    showToast("API key saved.");
  } catch (error) {
    showToast(error.message);
  }
});

analysisModal.addEventListener("click", (event) => { if (event.target === analysisModal) analysisModal.classList.remove("open"); });
settingsModal.addEventListener("click", (event) => { if (event.target === settingsModal) settingsModal.classList.remove("open"); });

loadLeagues();
loadFixtures();
