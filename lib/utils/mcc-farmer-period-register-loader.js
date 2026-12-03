async function loadFarmerPeriodRegister({ fetchImpl = fetch, url, signal, isCurrent }) {
  const response = await fetchImpl(url, { credentials: 'include', signal });
  const body = await response.json();
  if (!isCurrent()) return null;
  if (!response.ok) throw new Error(body.message || 'Failed to load register.');
  if (!body || !Array.isArray(body.entries)) {
    throw new Error('The farmer register response was invalid.');
  }
  return body;
}

module.exports = { loadFarmerPeriodRegister };
