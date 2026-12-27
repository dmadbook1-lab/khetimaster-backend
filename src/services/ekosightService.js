import axios from 'axios';

/*
 * Ekosight soil testing partner API.
 *
 *   POST /partner-v2/booking                    -> creates booking, issues sample IDs
 *   GET  /partner-v2/reportdata/sampleid/:id    -> final report (404 until finalised)
 *
 * Env: EKOSIGHT_BASE_URL, EKOSIGHT_API_KEY (the key never leaves the server).
 */

export const isConfigured = () =>
  Boolean(String(process.env.EKOSIGHT_BASE_URL ?? '').trim()) &&
  Boolean(String(process.env.EKOSIGHT_API_KEY ?? '').trim());

const client = () =>
  axios.create({
    baseURL: String(process.env.EKOSIGHT_BASE_URL).trim().replace(/\/+$/, ''),
    headers: { 'x-api-key': String(process.env.EKOSIGHT_API_KEY).trim() },
    timeout: 20000,
  });

// Booking response (confirmed against the QA API):
//   { success: true, message: '...', samples: ['S0009872'] }
// The other names are accepted too in case the shape differs elsewhere.
const ID_KEYS = new Set(['samples', 'sample_id', 'sampleid', 'sample_code', 'samplecode', 'sample_ids', 'sampleids']);

export const extractSampleIds = (value, found = []) => {
  if (Array.isArray(value)) {
    value.forEach((v) => extractSampleIds(v, found));
  } else if (value && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) {
      if (ID_KEYS.has(key.toLowerCase().replace(/[-\s]/g, ''))) {
        (Array.isArray(v) ? v : [v]).forEach((x) => {
          if (typeof x === 'string' || typeof x === 'number') found.push(String(x));
        });
      } else {
        extractSampleIds(v, found);
      }
    }
  }
  return [...new Set(found)];
};

export async function createBooking(sample, fieldOfficerId) {
  const body = { data: [sample] };
  const config = {};
  if (fieldOfficerId) {
    body.metadata = { field_officer_id: fieldOfficerId };
    config.headers = { field_officer_id: fieldOfficerId };
  }
  const { data } = await client().post('/partner-v2/booking', body, config);
  return { raw: data, sampleIds: extractSampleIds(data) };
}

// Guide: a report is only final when report_status === 'S'. While the lab
// works the API answers 200 with 'P' (processing; also UR / UF while
// finalising) or 'R' (under review); 404 means the sample id is unknown or
// outside this partner's scope.
export const isFinalReport = (data) => {
  if (!data || typeof data !== 'object') return false;
  if (data.report_status !== undefined) return data.report_status === 'S';
  return ['nitrogen', 'phosphorus', 'potassium', 'ph'].some(
    (k) => data[k] !== undefined && data[k] !== null && data[k] !== '',
  );
};

// Returns { report, reportStatus, message }; report is null until final.
export async function fetchReport(sampleId) {
  try {
    const { data } = await client().get(
      `/partner-v2/reportdata/sampleid/${encodeURIComponent(sampleId)}`,
    );
    if (isFinalReport(data)) return { report: data, reportStatus: 'S', message: '' };
    return {
      report: null,
      reportStatus: String(data?.report_status ?? 'P'),
      message: String(data?.message ?? ''),
    };
  } catch (error) {
    if (error.response?.status === 404) {
      return { report: null, reportStatus: 'NF', message: 'Sample not found' };
    }
    throw error;
  }
}

// Existing farms for a farmer (lets a booking link to a farm already on file).
export async function fetchFarmsByMobile(mobileNo) {
  const { data } = await client().get(`/partner-v2/farms/${encodeURIComponent(mobileNo)}`);
  return Array.isArray(data) ? data : [];
}
