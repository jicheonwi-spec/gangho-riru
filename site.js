const byId = (id) => document.getElementById(id);
const lengthLabel = (value) => `${Array.from(value).length.toLocaleString('ko-KR')}자`;
const promptDocuments = { world: globalThis.ganghoWorld, prompts: globalThis.ganghoEssentialPrompts };
const routes = { world: '세계관', prompts: '필수 프롬포트', characters: '캐릭터', lore: '세부 설정 로어북' };
const characters = globalThis.ganghoCharacters;
const portraitFiles = globalThis.ganghoPortraits || {};
const characterNames = new Set(characters.map(({ name }) => name));
const portraitOnlyCharacters = Object.keys(portraitFiles)
  .filter((name) => !characterNames.has(name))
  .map((name) => ({ name }));
const lists = {
  characters: [...characters, ...portraitOnlyCharacters],
  lore: globalThis.ganghoLore.filter(({ name, short, keywords, body }) => name || short || keywords || body),
};
const emptyFilters = { query: '', group: '', life: '', importance: '' };
const filters = { characters: { ...emptyFilters }, lore: { ...emptyFilters } };
const tabs = [...document.querySelectorAll('.tabs a')];
const detail = byId('detail');
const search = byId('search');
const group = byId('group');
const life = byId('life');
const importance = byId('importance');
let currentPage;
let noticeTimer;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function showNotice(message) {
  const notice = byId('notice');
  window.clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.hidden = false;
  noticeTimer = window.setTimeout(() => { notice.hidden = true; }, 2800);
}

async function copyText(value) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
    } else {
      const previousFocus = document.activeElement;
      const input = element('textarea');
      input.value = value;
      input.readOnly = true;
      input.style.cssText = 'position:fixed;opacity:0;inset:0 auto auto 0';
      document.body.append(input);
      input.select();
      const copied = document.execCommand('copy');
      input.remove();
      previousFocus?.focus();
      if (!copied) throw new Error('Clipboard unavailable');
    }
    showNotice('클립보드에 복사했습니다.');
  } catch {
    showNotice('복사 권한을 확인하거나 텍스트를 선택해 주세요.');
  }
}

function copyButton(label, text, primary = false) {
  const button = element('button', label, primary ? 'copy primary' : 'copy');
  button.type = 'button';
  button.addEventListener('click', () => copyText(text));
  return button;
}

function statusBadge(status) {
  const tone = { 사망: 'dead', 생존: 'alive' }[status] || 'pending';
  return element('span', status, `status ${tone}`);
}

function entryName(item) {
  return item.name || `항목 ${item.slot}`;
}

function entryHash(page, name) {
  return `#${page}/${encodeURIComponent(name)}`;
}

function route() {
  const [path, encodedName] = window.location.hash.slice(1).split('/');
  const page = path === 'lorebook' ? 'lore' : Object.hasOwn(routes, path) ? path : 'world';
  try {
    const name = encodedName && decodeURIComponent(encodedName);
    const renamed = name && lists[page]?.find((item) => item.aliases?.includes(name));
    return { page, name: renamed?.name ?? name };
  } catch {
    return { page };
  }
}

function normalized(value) {
  return value.normalize('NFKC').toLocaleLowerCase('ko-KR').replace(/\s+/g, '');
}

function keywordsOf(item) {
  return item.keywords || item.plot?.keywords || item.book?.keywords || '';
}

function shortOf(item) {
  return item.short || item.plot?.short || item.book?.short || '';
}

function matchesFilters(item, state) {
  return (!state.group || item.group === state.group)
    && (!state.life || state.life === (item.status || '미기재'))
    && (!state.importance || Boolean(item.rank) === (state.importance === 'ranked'));
}

function searchPriority(item, query) {
  if (!query) return 0;
  const name = normalized(entryName(item));
  if (name === query) return 0;
  if (name.includes(query)) return 1;
  const searchTerms = [...keywordsOf(item).split(','), ...(item.aliases || [])];
  if (searchTerms.some((term) => normalized(term).includes(query))) return 2;
  const descriptions = [
    item.short, item.body, item.past, item.plot?.short, item.plot?.body,
    item.plot?.extra, item.book?.short, item.book?.body,
  ];
  return descriptions.some((value) => value && normalized(value).includes(query)) ? 3 : -1;
}

function configureFilters(page) {
  const state = filters[page];
  const groups = [...new Set(lists[page].map((item) => item.group).filter(Boolean))];
  group.replaceChildren(new Option('전체', ''), ...groups.map((name) => new Option(name, name)));
  const statuses = [...new Set(lists.characters.map((item) => item.status || '미기재'))];
  life.replaceChildren(new Option('전체', ''), ...statuses.map((status) => new Option(status, status)));
  search.value = state.query;
  group.value = state.group;
  life.value = state.life;
  importance.value = state.importance;
  byId('life-field').hidden = page !== 'characters';
  byId('importance-field').hidden = page !== 'characters';
}

function displayDescription(title, content) {
  const section = element('section', undefined, 'description');
  section.append(element('h4', title));
  section.append(typeof content === 'string' ? element('p', content) : content);
  return section;
}

function formatCharacterDescription(text) {
  const fieldPattern = /^(?:□\s*)?(이름|성별|나이|외모|외형|몸매|소속|지위|직책|직업|경지|술사 등급|별호|무기|무공|심상무도|성격|행동|말투|특징|특이사항|과거)\s*(?:·|[:：])\s*(.*)$/;
  const introduction = [];
  const fields = [];
  let lines = introduction;
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(fieldPattern) || line.match(/^■\s*(\S.*?)\s*$/);
    if (match) {
      lines = [match[2] || ''];
      fields.push({ label: match[1], lines });
    } else {
      lines.push(line);
    }
  }
  if (!fields.length) return text;

  const content = document.createDocumentFragment();
  const opening = introduction.join('\n').trim();
  if (opening) content.append(element('p', opening));
  const definitions = element('dl', undefined, 'fields');
  for (const field of fields) {
    const row = element('div');
    row.append(element('dt', field.label), element('dd', field.lines.join('\n').trim()));
    definitions.append(row);
  }
  content.append(definitions);
  return content;
}

function renderPortraits(name, slots, gallery = false) {
  const portraits = element('div', undefined, gallery ? 'portrait-gallery' : 'portrait-pair');
  for (const [label, frameClass, src] of slots) {
    const figure = element('figure', undefined, 'portrait-column');
    figure.append(element('figcaption', label));
    const empty = () => element('p', '이미지 없음', `portrait ${frameClass} original-empty`);
    if (src) {
      const link = element('a', undefined, `portrait ${frameClass}`);
      link.href = src;
      link.target = '_blank';
      link.rel = 'noopener';
      const image = element('img');
      image.alt = `${name} ${label}`;
      image.decoding = 'async';
      if (gallery) image.loading = 'lazy';
      image.addEventListener('error', () => link.replaceWith(empty()), { once: true });
      image.src = src;
      link.append(image);
      figure.append(link);
    } else {
      figure.append(empty());
    }
    portraits.append(figure);
  }
  return portraits;
}

function renderDetail(item, page) {
  detail.replaceChildren();
  if (!item) {
    const heading = element('h3', '일치하는 항목이 없습니다.');
    heading.id = 'detail-title';
    detail.append(heading);
    return;
  }

  const isCharacter = page === 'characters';
  const heading = element('h3', entryName(item));
  heading.id = 'detail-title';
  heading.tabIndex = -1;
  const identity = element('div', undefined, 'identity');
  const labels = element('div', undefined, 'actions');
  if (item.rank) labels.append(element('span', `${item.rank}위`, 'tag'));
  if (item.group) labels.append(element('span', item.group, 'tag'));
  if (item.status) labels.append(statusBadge(item.status));
  const intro = element('div');
  intro.append(labels, heading);
  const short = shortOf(item);
  if (short) intro.append(element('p', short, 'subtitle'));
  const [primary, ...variants] = isCharacter
    ? (portraitFiles[item.name] || []).map((filename) => `portraits/${encodeURIComponent(filename)}?v=portrait-gallery-update`)
    : [];
  if (isCharacter) {
    const slots = [['프로필 사진', 'profile-frame', primary || item.profile]];
    if (item.halfPortrait) slots.push(['반신 사진', 'profile-frame', item.halfPortrait]);
    if (item.original) slots.push(['원본 이미지', 'original-frame', item.original]);
    identity.append(renderPortraits(item.name, slots));
  }
  identity.append(intro);
  detail.append(identity);
  if (variants.length) {
    const slots = variants.map((src, index) => [`프로필 ${index + 2}`, 'profile-frame', src]);
    detail.append(renderPortraits(item.name, slots, true));
  }

  const keywords = keywordsOf(item);
  const keywordArea = element('div', undefined, 'keyword-area');
  if (keywords) {
    const tags = element('ul', undefined, 'tags');
    tags.setAttribute('aria-label', '키워드');
    tags.append(...keywords.split(',').map((word) => word.trim()).filter(Boolean).map((word) => element('li', word, 'tag')));
    keywordArea.append(tags);
  }
  const actions = element('div', undefined, 'actions');
  detail.append(keywordArea, actions);

  const header = [entryName(item), short, keywords && `키워드\n${keywords}`, item.status && `생존 상태: ${item.status}`].filter(Boolean);
  if (!isCharacter) {
    actions.append(copyButton('항목 전체 복사', [...header, item.body].filter(Boolean).join('\n\n'), true));
    if (item.body) {
      actions.append(copyButton('설명 복사', item.body), element('span', lengthLabel(item.body), 'measure'));
      detail.append(displayDescription('상세 설정', item.body));
    }
    return;
  }

  const basic = item.plot?.body || item.book?.body;
  const bookContent = item.plot?.body && item.book?.body && item.book.body !== item.plot.body
    ? item.book.body
    : '';
  const bookShort = item.book?.short && item.book.short !== short ? item.book.short : '';
  const sections = [
    ['기본 설명', basic, '기본 설명 복사'],
    ['설정집 짧은 설명', bookShort],
    ['설정집 인물 설명', bookContent, '설정집 설명 복사'],
    ['플롯 전용 추가 설명', item.plot?.extra, '추가 설명 복사'],
    ['과거 추가 설명', item.past, '과거 설명 복사'],
  ].filter(([, value]) => value);
  const fullText = [
    ...header,
    ...sections.map(([title, value]) => `${title}\n${value}`),
  ].join('\n\n');
  actions.append(copyButton('항목 전체 복사', fullText, true));
  if (basic) actions.append(copyButton('기본 설명 복사', basic), element('span', lengthLabel(basic), 'measure'));
  for (const [title, value, copyLabel] of sections) {
    const section = displayDescription(title, formatCharacterDescription(value));
    if (copyLabel && value !== basic) {
      const sectionActions = element('div', undefined, 'actions');
      sectionActions.append(copyButton(copyLabel, value), element('span', lengthLabel(value), 'measure'));
      section.append(sectionActions);
    }
    detail.append(section);
  }
}

function renderCatalog(page, name) {
  const state = filters[page];
  const query = normalized(state.query);
  const items = lists[page]
    .filter((item) => matchesFilters(item, state))
    .map((item) => ({ item, priority: searchPriority(item, query) }))
    .filter(({ priority }) => priority >= 0)
    .sort((left, right) => left.priority - right.priority)
    .map(({ item }) => item);
  const selected = items.find((item) => entryName(item) === name) || items[0];
  byId('results').textContent = `${items.length.toLocaleString('ko-KR')}개 항목`;
  const entries = byId('entries');
  const previousScroll = entries.scrollTop;
  const fragment = document.createDocumentFragment();
  for (const item of items) {
    const li = element('li');
    const link = element('a');
    link.href = entryHash(page, entryName(item));
    if (item === selected) link.setAttribute('aria-current', 'true');
    const title = element('span', undefined, 'entry-name');
    if (item.rank) title.append(element('span', `${item.rank}위`, 'rank'));
    title.append(element('span', entryName(item)));
    if (item.status === '사망' || item.status === '확정 대기') title.append(statusBadge(item.status));
    link.append(title);
    const short = shortOf(item);
    if (short) link.append(element('span', short, 'entry-short'));
    li.append(link);
    fragment.append(li);
  }
  entries.replaceChildren(fragment);
  entries.scrollTop = previousScroll;
  renderDetail(selected, page);
}

function renderRoute() {
  const { page, name } = route();
  const pageChanged = page !== currentPage;
  const isCatalog = Object.hasOwn(lists, page);
  currentPage = page;
  for (const promptPage of Object.keys(promptDocuments)) byId(promptPage).hidden = page !== promptPage;
  byId('catalog').hidden = !isCatalog;
  for (const tab of tabs) {
    if (tab.dataset.page === page) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  if (!isCatalog) return;
  byId('catalog-title').textContent = routes[page];
  const item = lists[page].find((entry) => entryName(entry) === name);
  const state = filters[page];
  if (item && (!matchesFilters(item, state) || searchPriority(item, normalized(state.query)) < 0)) {
    Object.assign(state, emptyFilters);
    configureFilters(page);
  } else if (pageChanged) {
    configureFilters(page);
  }
  if (pageChanged) byId('entries').scrollTop = 0;
  renderCatalog(page, name);
}

function onFilter() {
  filters[currentPage] = { query: search.value, group: group.value, life: life.value, importance: importance.value };
  byId('entries').scrollTop = 0;
  renderCatalog(currentPage, route().name);
}

for (const [page, promptText] of Object.entries(promptDocuments)) {
  byId(`${page}-text`).append(element('p', promptText));
  byId(`${page}-length`).textContent = lengthLabel(promptText);
  byId(`copy-${page}`).addEventListener('click', () => copyText(promptText));
}
byId('character-count').textContent = lists.characters.length;
byId('lore-count').textContent = lists.lore.length;
document.querySelector('.skip').addEventListener('click', (event) => {
  event.preventDefault();
  byId('main').focus();
});
search.addEventListener('input', onFilter);
group.addEventListener('change', onFilter);
life.addEventListener('change', onFilter);
importance.addEventListener('change', onFilter);
byId('entries').addEventListener('click', (event) => {
  const link = event.target.closest('a');
  if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (window.location.hash !== link.hash) window.history.pushState(null, '', link.hash);
  renderRoute();
  byId('detail-title')?.focus({ preventScroll: true });
  if (window.matchMedia('(max-width: 760px)').matches) detail.scrollIntoView({ block: 'start' });
});
window.addEventListener('hashchange', renderRoute);
renderRoute();
