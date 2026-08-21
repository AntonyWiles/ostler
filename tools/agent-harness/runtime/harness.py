#!/usr/bin/env python3
"""Local, standard-library collaboration runtime."""
from __future__ import annotations
import argparse, hashlib, json, os, shutil, subprocess, time, uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT=Path.cwd()
_pointer=ROOT/'.agent-harness'/'data-root.txt'
DATA=Path(os.environ.get('AGENT_HARNESS_DATA_ROOT', _pointer.read_text(encoding='utf-8').strip() if _pointer.exists() else ROOT/'.agent-harness'))
HISTORY=DATA/'history'; STATE=DATA/'state.json'; SESSIONS=DATA/'temp-agents'; LOCK=DATA/'state.lock'; DEPTH=0
IGNORE={'.git','.agent-harness','temp-agents','node_modules','vendor','dist','build','__pycache__','.venv'}
def now(): return datetime.now(timezone.utc).isoformat(timespec='seconds')
def run(args,cwd=ROOT): return subprocess.run(args,cwd=cwd,text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=False)
def initial(): return {'version':1,'updated_at':now(),'agents':{},'files':{},'locks':{},'tasks':[],'snapshots':[]}
def init():
    DATA.mkdir(exist_ok=True); SESSIONS.mkdir(exist_ok=True)
    if not STATE.exists(): save(initial())
    if not (HISTORY/'.git').exists():
        HISTORY.mkdir(exist_ok=True); run(['git','init','-q'],HISTORY); run(['git','config','user.name','Agent Harness'],HISTORY); run(['git','config','user.email','agent-harness@local'],HISTORY)
def load(): init(); return json.loads(STATE.read_text(encoding='utf-8'))
def save(s):
    s['updated_at']=now(); tmp=STATE.with_name(f'.state-{os.getpid()}-{uuid.uuid4().hex}.tmp'); tmp.write_text(json.dumps(s,indent=2,sort_keys=True),encoding='utf-8'); os.replace(tmp,STATE)
@contextmanager
def locked():
    global DEPTH
    if DEPTH: DEPTH+=1; yield; DEPTH-=1; return
    init(); end=time.monotonic()+30
    while True:
        try: fd=os.open(LOCK,os.O_CREAT|os.O_EXCL|os.O_WRONLY); os.close(fd); break
        except FileExistsError:
            try: stale=time.time()-LOCK.stat().st_mtime>120
            except FileNotFoundError: continue
            if stale: LOCK.unlink(missing_ok=True)
            elif time.monotonic()>end: raise SystemExit('Timed out waiting for datastore lock')
            else: time.sleep(.05)
    DEPTH=1
    try: yield
    finally: DEPTH=0; LOCK.unlink(missing_ok=True)
def rel(path): return Path(path).resolve().relative_to(ROOT.resolve()).as_posix()
def digest(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda:f.read(1048576),b''): h.update(chunk)
    return h.hexdigest()
def snapshot(path,event='modified'):
    with locked():
        s=load(); key=rel(path); value=digest(path) if path.exists() else None
        if s['files'].get(key,{}).get('hash')==value:return False
        dest=HISTORY/'files'/key; dest.parent.mkdir(parents=True,exist_ok=True)
        if path.exists(): shutil.copy2(path,dest)
        elif dest.exists(): dest.unlink()
        rec={'id':uuid.uuid4().hex[:12],'file':key,'hash':value,'event':event,'at':now()}; s['files'][key]={'hash':value,'last_seen':rec['at'],'event':event}; s['snapshots']=(s['snapshots']+[rec])[-2000:]; save(s); run(['git','add','-A'],HISTORY); run(['git','commit','-qm',f'{event}: {key}'],HISTORY); return True
def scan():
    s=load(); seen=set(); count=0
    for p in ROOT.rglob('*'):
        if p.is_file() and not any(x in IGNORE for x in p.relative_to(ROOT).parts): seen.add(rel(p)); count+=snapshot(p)
    for key,val in s['files'].items():
        if key not in seen and val.get('hash') is not None: count+=snapshot(ROOT/key,'deleted')
    return count
def session(a):
    with locked():
        s=load()
        if a.action=='start':
            sid=a.id or f'{datetime.now():%Y%m%d-%H%M%S}-{uuid.uuid4().hex[:5]}'; folder=SESSIONS/sid; folder.mkdir(exist_ok=False); s['agents'][sid]={'id':sid,'title':a.title,'overview':a.overview,'status':'active','note':a.note or '','updated_at':now()}; save(s); (folder/'STATUS.md').write_text(f'# {a.title}\n\n{a.overview}\n\n- Status: active\n- Note: {a.note or ""}\n'); print(sid)
        else:
            item=s['agents'].get(a.id)
            if not item: raise SystemExit('Unknown session id')
            item.update(note=a.note,status='done' if a.done else 'active',updated_at=now()); save(s)
def task(a):
    with locked():
        s=load()
        if a.action=='add': s['tasks'].append({'id':uuid.uuid4().hex[:8],'title':a.title,'details':a.details or '','state':'open','owner':None,'created_at':now()})
        else:
            item=next((x for x in s['tasks'] if x['id']==a.id),None)
            if not item: raise SystemExit('Unknown task id')
            if a.action=='claim':
                if item['owner'] not in (None,a.session): raise SystemExit(f"Task already claimed by {item['owner']}")
                item.update(state='claimed',owner=a.session)
            elif a.action=='done': item.update(state='done',owner=a.session or item['owner'])
            else: item.update(state='open',owner=None)
        save(s); print(json.dumps(s['tasks'],indent=2))
def fileop(a):
    with locked():
        s=load(); key=rel(a.file)
        if a.action=='check': print(json.dumps({'file':key,'state':s['files'].get(key,{}),'lock':s['locks'].get(key)},indent=2)); return
        if a.action=='checkout': s['files'].setdefault(key,{})['presence']={'session':a.session,'at':now()}
        elif a.action=='checkin': s['files'].setdefault(key,{}).pop('presence',None)
        elif a.action=='lock':
            old=s['locks'].get(key)
            if old and old['session']!=a.session: raise SystemExit(f"Locked by {old['session']}")
            s['locks'][key]={'session':a.session,'at':now(),'reason':a.reason or ''}
        else: s['locks'].pop(key,None)
        save(s)
def serve(port):
    class H(BaseHTTPRequestHandler):
        def do_GET(self):
            s=load(); payload={'/status':s,'/files':s['files'],'/tasks':s['tasks'],'/agents':s['agents'],'/snapshots':s['snapshots'][-100:]}.get(self.path)
            if payload is None:self.send_error(404);return
            body=json.dumps(payload).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(body)
        def log_message(self,*_):pass
    ThreadingHTTPServer(('127.0.0.1',port),H).serve_forever()
def main():
    p=argparse.ArgumentParser(); subs=p.add_subparsers(dest='cmd',required=True);subs.add_parser('init');w=subs.add_parser('watch');w.add_argument('--interval',type=float,default=3);s=subs.add_parser('serve');s.add_argument('--port',type=int,default=8742);subs.add_parser('status')
    x=subs.add_parser('session');q=x.add_subparsers(dest='action',required=True);z=q.add_parser('start');z.add_argument('--title',required=True);z.add_argument('--overview',required=True);z.add_argument('--note');z.add_argument('--id');z=q.add_parser('update');z.add_argument('id');z.add_argument('--note',required=True);z.add_argument('--done',action='store_true')
    x=subs.add_parser('task');q=x.add_subparsers(dest='action',required=True);z=q.add_parser('add');z.add_argument('title');z.add_argument('--details');
    for n in ('claim','release','done'):z=q.add_parser(n);z.add_argument('id');z.add_argument('--session')
    x=subs.add_parser('file');q=x.add_subparsers(dest='action',required=True);z=q.add_parser('check');z.add_argument('file')
    for n in ('checkout','checkin','lock','unlock'):z=q.add_parser(n);z.add_argument('file');z.add_argument('--session',required=True);z.add_argument('--reason')
    a=p.parse_args()
    if a.cmd=='init':init();print('Initialized .agent-harness')
    elif a.cmd=='watch':init();
    if a.cmd=='watch':
        while True:scan();time.sleep(a.interval)
    elif a.cmd=='serve':serve(a.port)
    elif a.cmd=='status':print(json.dumps(load(),indent=2))
    elif a.cmd=='session':session(a)
    elif a.cmd=='task':task(a)
    elif a.cmd=='file':fileop(a)
if __name__=='__main__':main()
