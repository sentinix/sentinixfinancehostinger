// The day after a YYYY-MM-DD date: date filters can be set up to tomorrow (tomorrow's load and bills may already be entered).
export const nextDay = d => new Date(Date.parse(d + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
