import { DateTime } from 'luxon';
import {
  eligibleEmployees,
  generateSchedule,
  validateSchedule,
  weekStart,
} from '../../../backend/src/scheduler';
import { draft, generate, id, inputs, notify, seed, stamp, type Demo } from './data';
import { report } from './report';
import type { Employee, RequestItem, Revision } from '../types';

const key = 'crewx.demo.v1';
let memory: Demo | undefined;
function read() {
  if (!memory) {
    try {
      memory = JSON.parse(sessionStorage.getItem(key) || 'null');
    } catch {}
    memory ??= seed();
  }
  return memory;
}

export function demoApi(path: string, options: RequestInit) {
  if (path === '/auth/reset-demo') {
    memory = undefined;
    sessionStorage.removeItem(key);
    return {};
  }
  if (path === '/auth/me' && !memory && !sessionStorage.getItem(key))
    throw new Error('Choose a demo role.');
  const write = options.method && options.method !== 'GET';
  const db = write ? structuredClone(read()) : read();
  const url = new URL(path, location.origin),
    [resource, item, action, operation] = url.pathname.slice(1).split('/');
  const body = JSON.parse(String(options.body || '{}'));
  delete body.password;
  const result = dispatch(
    db,
    resource,
    item,
    action,
    operation,
    url.searchParams,
    options.method || 'GET',
    body,
  );
  if (write) {
    sessionStorage.setItem(key, JSON.stringify(db));
    memory = db;
  }
  return structuredClone(result);
}

function dispatch(
  db: Demo,
  resource: string,
  item: string,
  action: string,
  operation: string,
  q: URLSearchParams,
  method: string,
  body: Record<string, any>,
) {
  const get = method === 'GET',
    zone = db.organisation.timezone;
  if (resource === 'auth' && item === 'login') {
    const account = db.users.find((u) => u.id === body.email && u.active);
    if (!account) throw new Error('Reset the demo to restore this account.');
    db.current = account.id;
  }
  if (resource === 'auth' && item === 'logout') {
    delete db.current;
    return {};
  }
  const user = db.users.find((u) => u.id === db.current);
  if (!user) throw new Error('Choose a demo role.');
  if (resource === 'auth') {
    if (item === 'profile') user.name = body.name;
    return { user, csrf: 'demo' };
  }
  const admin = user.role === 'ADMIN',
    staff = user.role !== 'EMPLOYEE';
  const allowed = (d: string) => admin || user.departmentIds.includes(d);
  const visible = (e: Employee) =>
    user.employeeId === e.id || (staff && e.departmentIds.some(allowed));
  const departments = db.departments.filter((d) => allowed(d.id));
  const employees = db.employees.filter(visible);
  const start = q.get('start') || '',
    end = q.get('end') || '',
    department = q.get('departmentId');
  const log = (event: string, departmentId?: string, details: object = {}) =>
    db.audit.unshift({
      id: id(),
      actorName: user.name,
      action: event,
      entityType: event.split('.')[0],
      createdAt: stamp(),
      departmentId,
      details,
    });
  if (resource === 'bootstrap')
    return { organisation: db.organisation, departments, serverTime: stamp() };
  if (resource === 'notifications') {
    const mine = db.notices.filter((n) => n.userId === user.id);
    if (item === 'read') for (const n of mine) if (!body.id || n.id === body.id) n.readAt = stamp();
    return mine;
  }
  if (resource === 'employees' && get) return employees;
  if (resource === 'rosters' && get) {
    const selected = new Map<string, Revision>();
    for (const r of db.revisions) {
      const d = r.roster.departmentId,
        week = r.roster.weekStart;
      if (
        !allowed(d) ||
        (department && d !== department) ||
        week < weekStart(start, zone) ||
        week > weekStart(end, zone)
      )
        continue;
      if (r.status === 'DRAFT' && (!staff || q.get('view') === 'published')) continue;
      if (selected.get(r.rosterId)?.status !== 'DRAFT') selected.set(r.rosterId, r);
    }
    const rows = [...selected.values()];
    if (staff) return rows;
    return rows
      .map((r) => ({
        ...r,
        shifts: r.shifts
          .map((s) => ({
            ...s,
            assignments: s.assignments.filter((a) => a.employeeId === user.employeeId),
          }))
          .filter((s) => s.assignments.length),
      }))
      .filter((r) => r.shifts.length);
  }
  const requests = db.requests.filter((x) => employees.some((e) => e.id === x.employeeId));
  if (resource === 'requests' && !item)
    return {
      leaves: requests.filter((x) => x.type),
      availability: requests.filter((x) => !x.type),
    };
  if (resource === 'leave' || resource === 'availability') {
    const employee = employees.find((e) => e.id === body.employeeId && e.active);
    if (!employee) throw new Error('Choose an active employee.');
    if (resource === 'leave' && !(Date.parse(body.end) > Date.parse(body.start)))
      throw new Error('Choose a valid leave period.');
    db.requests.unshift({
      ...body,
      id: id(),
      employee,
      employeeId: employee.id,
      createdAt: stamp(),
      version: 1,
      note: body.note,
      status: 'PENDING',
      decisionNote: null,
    });
    for (const u of db.users)
      if (
        u.role === 'ADMIN' ||
        (u.role === 'MANAGER' && u.departmentIds.some((d) => employee.departmentIds.includes(d)))
      )
        notify(db, u.id, 'New request', employee.name + ' submitted a ' + resource + ' request.');
    log(resource + '.requested', employee.departmentIds[0], { employee: employee.name });
    return db.requests[0];
  }
  if (resource === 'requests') {
    const request = requests.find((x) => x.id === action);
    if (!request) throw new Error('Request unavailable.');
    if (operation === 'impact') return affected(db, request).flatMap((x) => x.shifts);
    request.status = operation === 'cancel' ? 'CANCELLED' : body.status;
    request.decisionNote = body.note || null;
    request.version++;
    if (request.status === 'APPROVED') {
      const changes = affected(db, request);
      if (request.effectiveFrom)
        db.employees
          .find((e) => e.id === request.employeeId)!
          .availability.unshift(pattern(request));
      for (const { revision, shifts } of changes) {
        const next = draft(db, revision.roster.departmentId, revision.roster.weekStart);
        for (const s of [
          ...shifts,
          ...next.shifts.filter((s) => shifts.some((x) => x.key === s.key)),
        ])
          s.assignments = s.assignments.filter((a) => a.employeeId !== request.employeeId);
        next.shifts = generateSchedule(next.shifts, ...inputs(db, next)).shifts;
        next.version++;
      }
    }
    for (const u of db.users.filter((u) => u.employeeId === request.employeeId))
      notify(
        db,
        u.id,
        'Request ' + request.status.toLowerCase(),
        body.note || 'Your request was updated.',
      );
    log(item + '.' + request.status.toLowerCase(), request.employee.departmentIds[0], {
      employee: request.employee.name,
    });
    return request;
  }
  if (!staff) throw new Error('Choose a manager or System Admin account.');
  if (resource === 'reports') {
    const selected = departments.filter((d) => !department || department === d.id);
    return report(
      db,
      selected,
      employees.filter((e) => selected.some((d) => e.departmentIds.includes(d.id))),
      start,
      end,
    );
  }
  if (resource === 'audit')
    return db.audit
      .filter((e) => admin || (e.departmentId && allowed(e.departmentId)))
      .slice(0, 200);
  if (resource === 'rosters') {
    if (item === 'draft') return draft(db, body.departmentId, weekStart(body.date, zone));
    if (item === 'generate') {
      const from = DateTime.fromISO(body.start, { zone }),
        until = DateTime.fromISO(body.end, { zone });
      const gaps = [],
        began = performance.now();
      for (let date = from.startOf('week'); date <= until; date = date.plus({ weeks: 1 })) {
        const revision = draft(db, body.departmentId, date.toISODate()!);
        gaps.push(...generate(db, revision, body.start, body.end).gaps);
      }
      log('roster.generated', body.departmentId, { from: body.start, to: body.end });
      return { gaps, durationMs: performance.now() - began };
    }
    const r = db.revisions.find((x) => x.rosterId === item)!;
    return draft(db, r.roster.departmentId, r.roster.weekStart);
  }
  if (resource === 'shifts' || resource === 'revisions') {
    const r = db.revisions.find((x) => x.id === item || x.shifts.some((s) => s.id === item));
    if (!r || !allowed(r.roster.departmentId)) throw new Error('Roster unavailable.');
    const shift = r.shifts.find((s) => s.id === item);
    if (action === 'candidates') {
      const [people, leaves, rules, other] = inputs(db, r);
      return eligibleEmployees(shift!, [...r.shifts, ...other], people, leaves, rules);
    }
    if (action === 'validate') return validateSchedule(r.shifts, ...inputs(db, r));
    if (r.status !== 'DRAFT' || r.version !== body.version)
      throw new Error('Refresh the schedule and try again.');
    const departmentId = r.roster.departmentId;
    if (action === 'publish') {
      db.revisions = db.revisions.filter((x) => x.rosterId !== r.rosterId || x.id === r.id);
      r.status = 'PUBLISHED';
      r.gapAcknowledgement = body.acknowledgement || null;
      for (const u of db.users.filter((u) => u.departmentIds.includes(departmentId)))
        notify(
          db,
          u.id,
          'Schedule published',
          'Week of ' + r.roster.weekStart,
          '/schedule?date=' + r.roster.weekStart,
        );
      log('roster.published', departmentId, { week: r.roster.weekStart });
    } else if (method === 'DELETE') {
      if (shift) r.shifts = r.shifts.filter((s) => s.id !== item);
      else db.revisions = db.revisions.filter((x) => x.id !== r.id);
    } else {
      if (!(Date.parse(body.end) > Date.parse(body.start)))
        throw new Error('Shift end must follow its start.');
      delete body.version;
      if (shift) Object.assign(shift, body);
      else
        r.shifts.push({ ...body, id: id(), key: id(), departmentId } as Revision['shifts'][number]);
      log('shift.saved', departmentId, { name: body.name });
    }
    r.version++;
    return r;
  }
  if (resource === 'templates' && get) return db.templates.filter((t) => allowed(t.departmentId));
  if (!admin && resource !== 'templates') throw new Error('System Admin access required.');
  if (resource === 'settings') {
    if (!DateTime.now().setZone(body.timezone).isValid) throw new Error('Invalid timezone.');
    return Object.assign(db.organisation, body);
  }
  if (resource === 'users' && get) return db.users;
  if (resource === 'users' && item === user.id && (!body.active || body.role !== 'ADMIN'))
    throw new Error('Keep your System Admin account active.');
  const records: Record<string, { id: string }[]> = {
    employees: db.employees,
    users: db.users,
    templates: db.templates,
    departments: db.departments,
  };
  const list = records[resource];
  if (!list) throw new Error('Unavailable in the demo.');
  const index = list.findIndex((x) => x.id === item);
  log(resource + '.' + (method === 'DELETE' ? 'deleted' : 'saved'), body.departmentId, {
    name: body.name,
  });
  if (method === 'DELETE') {
    if (index >= 0) list.splice(index, 1);
    return {};
  }
  if (index >= 0) return Object.assign(list[index], body);
  const record = {
    ...body,
    id: id(),
    ...(resource === 'employees'
      ? { code: 'CX-' + String(list.length + 1).padStart(4, '0'), availability: [] }
      : {}),
  };
  list.push(record);
  return record;
}

function pattern(r: RequestItem) {
  return {
    effectiveFrom: r.effectiveFrom!,
    weekly: r.weekly || [],
    exceptions: r.exceptions || [],
  };
}
function affected(db: Demo, request: RequestItem) {
  const person = structuredClone(db.employees.find((e) => e.id === request.employeeId)!);
  if (request.effectiveFrom) person.availability.unshift(pattern(request));
  return db.revisions
    .filter((r) => r.status === 'PUBLISHED')
    .map((revision) => {
      const shifts = revision.shifts.filter(
        (s) =>
          s.assignments.some((a) => a.employeeId === person.id) &&
          (request.type
            ? Date.parse(s.start) < Date.parse(request.end!) &&
              Date.parse(s.end) > Date.parse(request.start!)
            : !eligibleEmployees(s, revision.shifts, [person], [], db.organisation)[0]?.eligible),
      );
      return { revision, shifts };
    })
    .filter((x) => x.shifts.length);
}
