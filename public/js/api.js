// Who is acting, sent with every request so the server can write the audit log. Read straight from storage to avoid importing role.js.
const actor = () => {
  try {
    const r = JSON.parse(localStorage.getItem('ps.role'));
    if (r?.role === 'MGU' && r.orgId) return { role: 'MGU', name: r.orgName };
  } catch {
    // Storage blocked or corrupt: treat as the carrier.
  }
  return { role: 'Carrier', name: 'Yash Gaur' };
};

const request = async (url, options = {}) => {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', 'X-Actor': encodeURIComponent(JSON.stringify(actor())) },
    ...options,
    body: options.body && JSON.stringify(options.body),
  });
  if (!res.ok) throw new Error((await res.json()).error || res.statusText);
  return res.status === 204 ? null : res.json();
};

export const api = (collection) => ({
  list: () => request(`/api/${collection}`),
  get: (id) => request(`/api/${collection}/${id}`),
  create: (data) => request(`/api/${collection}`, { method: 'POST', body: data }),
  update: (id, data) => request(`/api/${collection}/${id}`, { method: 'PATCH', body: data }),
  remove: (id) => request(`/api/${collection}/${id}`, { method: 'DELETE' }),
});
