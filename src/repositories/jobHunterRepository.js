import { apiRequest } from '../services/authSession.js'

const root = '/admin/job-hunter'
const post = (path, body) => apiRequest(root + path, { method: 'POST', body })

export const jobHunterRepository = {
  load: () => apiRequest(root),
  preview: (profile) => post('/preview', profile),
  save: (version, profile) =>
    apiRequest(root + '/profile', { method: 'PUT', body: { version, profile } }),
  inspect: (batch) => post('/import?preview=true', batch),
  ingest: (batch) => post('/import?preview=false', batch),
  analyze: (id) => post('/analyze/' + encodeURIComponent(id), {}),
}
