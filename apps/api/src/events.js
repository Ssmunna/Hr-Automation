// Importing this file registers every module's notification events. Both the API and the worker import it at boot.
import './modules/circulars/circulars.events.js';
import './modules/applications/applications.events.js';
import './modules/shortlists/shortlists.events.js';
import './modules/interviews/interviews.events.js';
import './modules/rejections/rejections.events.js';
// Scheduled action types (their handlers run in the worker, which imports this file too).
import './modules/rejections/rejections.actions.js';
import './modules/interviews/interviews.actions.js';
import './modules/shortlists/shortlists.actions.js';
