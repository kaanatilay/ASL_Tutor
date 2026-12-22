export default async function request(parameters, signal, method = 'GET', body) {
  const response = await fetch(`/__asl/demonstrations?${new URLSearchParams(parameters)}`, {
    method, signal, body: JSON.stringify(body),
    headers: { ...(body && { 'Content-Type': 'application/json' }), 'X-ASL-Local': '1' },
  })
  if (!response.ok) throw new Error((await response.json()).error)
  return 'video' in parameters ? response.blob() : response.json()
}

