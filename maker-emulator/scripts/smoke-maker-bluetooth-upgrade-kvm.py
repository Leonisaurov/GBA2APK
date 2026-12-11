#!/usr/bin/env python3
"""Regenerate a synthetic Player via the actual Maker across 0.1.31 → 0.1.32."""
import argparse
import hashlib
import importlib.util
import os
from pathlib import Path
import re
import shlex
import subprocess
import tempfile
import time
import xml.etree.ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parent


def module(name, file):
    spec = importlib.util.spec_from_file_location(name, ROOT / file)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


history = module('maker_health_history', 'smoke-maker-history-cover.py')
link = module('maker_health_link', 'smoke-maker-link-release-kvm.py')
cover, resume, dual = history.cover, link.resume, link.dual
BLUETOOTH = 'android.permission.BLUETOOTH_CONNECT'
CTRL = {'com.android.permissioncontroller', 'com.google.android.permissioncontroller'}


DOCUMENTS = {'com.android.documentsui', 'com.google.android.documentsui'}
INSTALLERS = {'com.android.packageinstaller', 'com.google.android.packageinstaller'} | CTRL
SAF_SAVE_IDS = {'android:id/button1', 'com.android.documentsui:id/button_save',
                'com.google.android.documentsui:id/button_save'}


def focused_display_owners(raw):
    """API35 may report several focus rows (e.g. inactive secondary display)."""
    rows = re.findall(r"(?m)^\s*mCurrentFocus\s*=\s*([^\r\n]+)$", raw)
    owners = set()
    for line in rows:
        if line.strip() == 'null':
            continue
        component = re.search(r"\bu0 ([A-Za-z][A-Za-z0-9_.]*)/", line)
        owners.add(component[1] if component else 'unclassified-window')
    return owners


def top_resumed_owners(raw):
    # Never infer resumed state from activity history or transition records.
    return set(re.findall(
        r"(?m)^\s*topResumedActivity\s*[=:]\s*ActivityRecord\{[^{}\r\n]*?"
        r"\bu0 ([A-Za-z][A-Za-z0-9_.]*)/", raw))


def save_target(tree, window_rows, activity_rows, screen):
    """Select one bounded, owned SAF control only with matching foreground evidence."""
    root = tree.find('./node')
    owner = root.get('package') if root is not None else None
    windows = focused_display_owners(window_rows)
    resumed = top_resumed_owners(activity_rows)
    if owner not in DOCUMENTS:
        if owner in INSTALLERS or windows & INSTALLERS or resumed & INSTALLERS:
            return None, 'intermediate-installer-or-permissions'
        return None, 'non-DocumentsUI-view'
    if windows and windows != {owner}:
        state = 'intermediate-installer-or-permissions' if windows & INSTALLERS else 'different-or-ambiguous-window'
        return None, state
    if resumed != {owner}:
        state = 'intermediate-installer-or-permissions' if resumed & INSTALLERS else 'different-or-unavailable-resumed-owner'
        return None, state

    buttons = []
    for node in root.iter('node'):
        if (node.get('package') != owner or node.get('resource-id') not in SAF_SAVE_IDS or
                node.get('class') not in ('android.widget.Button', 'android.widget.TextView') or
                node.get('enabled') != 'true' or node.get('clickable') != 'true'):
            continue
        # A generic android:id/button1 on a confirmation dialog is not enough.
        if cover.fold(node.get('text')) not in ('save','guardar'):
            continue
        match = re.fullmatch(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]', node.get('bounds',''))
        if match:
            x1, y1, x2, y2 = (int(n) for n in match.groups())
            if 0 <= x1 < x2 <= screen[0] and 0 <= y1 < y2 <= screen[1]:
                buttons.append(node)
    return (buttons[0], 'owned-DocumentsUI-save') if len(buttons) == 1 else (None, 'missing-or-ambiguous-save')


def visible_rect(node,screen):
    match = re.fullmatch(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]',node.get('bounds',''))
    if not match:
        return None
    x1,y1,x2,y2 = map(int,match.groups())
    return (x1,y1,x2,y2) if 0<=x1<x2<=screen[0] and 0<=y1<y2<=screen[1] else None


def maker_resume(raw):
    matches = set(re.findall(
        r"(?m)^\s*topResumedActivity\s*[=:]\s*ActivityRecord\{[^{}\r\n]*?"
        r"\bu0 ([^\s}]+)",raw))
    return matches in ({link.MAKER+'/.MakerActivity'},{link.MAKER+'/'+link.MAKER+'.MakerActivity'})


def history_probe(tree, windows, activities, title, package, action, screen, *, require_art=False):
    """Only look/scroll within the current Maker home; never use a dialog or stale tree."""
    root = tree.find('./node')
    owners = focused_display_owners(windows)
    if not maker_resume(activities):
        return None,None,'Maker-not-exact-top-resumed'
    if owners and owners != {link.MAKER}:
        return None,None,'another-or-ambiguous-focused-window'
    if root is None or root.get('package') != link.MAKER:
        return None,None,'non-Maker-accessibility-root'
    nodes = [n for n in root.iter('node') if n.get('package') == link.MAKER]
    texts = {n.get('text') for n in nodes if visible_rect(n,screen)}
    # Either panel's exact heading proves this is the single home screen.
    if not texts.intersection({'GBA2APK Maker','1. Elige un juego','2. Tu APK','Juegos anteriores'}):
        return None,None,'owned-non-home-window'
    target = history.history_action(tree,title,package,action,require_art=require_art)
    if target is not None and visible_rect(target,screen):
        return target,None,'owned-exact-history-action'
    state = 'history-action-clipped' if target is not None else 'no-exact-history-row'
    if title in texts:
        state = 'history-title-visible-without-exact-identity' if package not in texts else 'history-identity-visible-without-action'
    elif 'No pude abrir el historial.' in texts:
        state = 'Maker-reported-history-read-error'
    elif 'Todavía no hay juegos en el historial.' in texts:
        state = 'Maker-reported-empty-history'
    elif 'Cargando juegos…' in texts:
        state = 'history-still-loading'
    parents = {child:parent for parent in root.iter() for child in parent}
    panes = [n for n in nodes if n.get('class')=='android.widget.ScrollView' and
             n.get('scrollable')=='true' and visible_rect(n,screen)]
    def outer(p):
        q = parents.get(p)
        while q is not None:
            if q in panes:
                return False
            q = parents.get(q)
        return True
    panes = [visible_rect(p,screen) for p in panes if outer(p)]
    return None,panes[0] if len(panes)==1 else None,state


class Maker(history.Device):
    def history(self,title,package,action,*,require_art=False):
        deadline = time.monotonic()+52
        counts = {}
        scrolls = 0
        previous = None
        while time.monotonic()<deadline:
            try:
                activity = self.run('shell','dumpsys','activity','activities',timeout=8)
                windows = self.run('shell','dumpsys','window','displays',timeout=8)
                tree = self.fresh_ui_tree('/data/local/tmp/maker032-history.xml')
                target,pane,state = history_probe(tree,windows,activity,title,package,action,self.screen,
                                                 require_art=require_art)
                counts[state] = counts.get(state,0)+1
                if target is not None:
                    bounds = visible_rect(target,self.screen)
                    if previous==bounds:
                        print('PASS Android 35 exact Maker history row and visible regeneration action',flush=True)
                        return target
                    previous = bounds
                else:
                    previous = None
                    if pane is not None and scrolls < 8:
                        x1,y1,x2,y2 = pane
                        # Swipe inside the verified outer scroll container;
                        # use the left gutter rather than any history tile control.
                        x = x1+min(20,(x2-x1)//2)
                        top,bottom = y1+(y2-y1)*3//10,y1+(y2-y1)*8//10
                        y0,yend = (bottom,top) if scrolls < 5 else (top,bottom)
                        if bottom-top >= 90:
                            self.run('shell','input','swipe',str(x),str(y0),str(x),str(yend),'300')
                            scrolls += 1
            except (subprocess.SubprocessError,ET.ParseError):
                previous = None
                counts['fresh-evidence-unavailable'] = counts.get('fresh-evidence-unavailable',0)+1
            time.sleep(.3)
        stages = ', '.join(f'{name}={n}' for name,n in sorted(counts.items()))
        raise AssertionError(f'No exact Android 35 Maker history action; {stages or "no scans"}; scoped scrolls={scrolls}')

    def submit_android28_save(self):
        # The legacy caller name is inherited, but this runs on API35 only.
        # Wait through transient windows and re-read before touching coordinates.
        deadline = time.monotonic()+32
        last = 'foreground-not-ready'
        previous = None
        while time.monotonic() < deadline:
            try:
                activities = self.run('shell','dumpsys','activity','activities',timeout=8)
                windows = self.run('shell','dumpsys','window','displays',timeout=8)
                tree = self.fresh_ui_tree('/data/local/tmp/maker032-save.xml')
                target,last = save_target(tree,windows,activities,self.screen)
                key = (target.get('package'),target.get('resource-id'),target.get('bounds')) if target is not None else None
                if key is not None and key == previous:
                    # A null focus from the modern window dump is allowed only
                    # with two agreeing fresh accessibility/resumed snapshots.
                    if self.run('shell','am','get-current-user',timeout=5) == '0':
                        self.click(target)
                        print('PASS SAF: owned DocumentsUI Save on resumed API35 screen',flush=True)
                        return
                previous = key
            except (subprocess.CalledProcessError,subprocess.TimeoutExpired,ET.ParseError):
                last,previous = 'fresh-UI-unavailable',None
            time.sleep(.25)
        raise AssertionError('Android 35 SAF Save not safely available: '+last)


def player_focus_state(window_sections, activity_rows, nodes, package):
    # 'unknown' from one dump must not shadow an identified owner in another.
    # Ambiguous non-null focus never authorizes input.
    seen = {dual.focus_kind(raw.encode(),package) for raw in window_sections} - {'unknown'}
    for raw in window_sections:
        owners = focused_display_owners(raw)
        if len(owners) > 1:
            return 'other-window'
    focus = next(iter(seen)) if len(seen) == 1 else 'unknown' if not seen else 'other-window'
    resumed = dual.resumed_game(activity_rows.encode(),package)
    if focus == 'immersive-confirmation':
        return 'immersive-confirmation' if resumed else 'other-window'
    if focus not in ('game','app-window','unknown'):
        return focus
    if resumed and dual.ui_owner(nodes,package) == 'player':
        return 'player-owned-other-window' if focus == 'app-window' else 'player-direct'
    return 'unavailable'


class Api35Player(resume.Device):
    def foreground(self):
        windows = [self.lab_output('shell','dumpsys','window',section) or ''
                   for section in ('windows','displays')]
        if all(dual.focus_kind(raw.encode(),self.player)=='unknown' for raw in windows):
            windows.append(self.lab_output('shell','dumpsys','window') or '')
        activities = self.lab_output('shell','dumpsys','activity','activities') or ''
        try:
            nodes = self.dump()
        except (subprocess.CalledProcessError,subprocess.TimeoutExpired,ET.ParseError):
            nodes = []
        return player_focus_state(windows,activities,nodes,self.player),nodes

    def current_focus(self):
        state,_ = self.foreground()
        return state

    def viewport(self):
        stop = time.monotonic()+24
        while time.monotonic() < stop:
            try:
                size = self.lab_output('shell','wm','size')
                density = self.lab_output('shell','wm','density')
                image = subprocess.check_output(self.cmd+['exec-out','screencap','-p'],timeout=6)
                display = resume.lab.png_viewport(image)
                if (resume.lab.window_override(size or '')==(400,720) and
                        resume.lab.window_override(density or '',density=True)==160 and display==(720,400)):
                    return display
            except (subprocess.SubprocessError,ValueError):
                pass
            time.sleep(.3)
        raise AssertionError('Android 35 did not produce an attested 720x400 landscape viewport')

    def wait_toolbar(self,seconds=65,pause=time.sleep):
        stop = time.monotonic()+seconds
        last = 'unavailable'
        owner = 'empty'
        dismissed = False
        while time.monotonic()<stop:
            last,nodes = self.foreground()
            owner = dual.ui_owner(nodes,self.player)
            if last == 'immersive-confirmation' and not dismissed:
                # Only acknowledge the platform's exact tutorial, not an
                # app error, permission prompt, or arbitrary Android OK.
                target = dual.fullscreen_prompt(nodes,self.viewport())
                if target is not None:
                    confirm,after = self.foreground()
                    same = dual.fullscreen_prompt(after,(720,400)) if confirm==last else None
                    if same is not None and same.get('bounds') == target.get('bounds'):
                        self.click(same)
                        dismissed = True
                        print('PASS Android 35 exact fullscreen tutorial acknowledged',flush=True)
            elif last in ('player-direct','player-owned-other-window'):
                exact = [n for n in nodes if self.word('Menú del juego')(n) and resume.lab.actionable(n)]
                if len(exact)==1:
                    print('PASS owned Player toolbar and exact resumed activity on Android 35',flush=True)
                    return exact[0]
            pause(.25)
        raise AssertionError(f'Android 35 Player toolbar unverified; observed-focus={last}; ui-owner={owner}; '
                             f'fullscreen-acknowledged={dismissed}; {self.diagnostic()}')


def app_id(args, apk, expected_package, version):
    package, code, name, labels, _ = history.app_identity(args.aapt2, apk)
    assert re.fullmatch(expected_package, package) and (code, name) == version
    signer = history.app_signer(args.apksigner, apk)
    perms = subprocess.check_output([args.aapt2, 'dump', 'permissions', str(apk)], text=True, timeout=15)
    return package, signer, labels, perms


def permission_record(data):
    values = re.findall(r'(?m)^\s*'+re.escape(BLUETOOTH)+
                        r': granted=(true|false)\b[^\r\n]*?flags=\[([^\]]*)\]',data)
    assert len(values)==1, 'No unique Android runtime grant/flags record for Bluetooth'
    granted, raw_flags = values[0]
    return granted=='true', set(re.findall(r'[A-Z_]+',raw_flags))


def permission_state(dev, application):
    data = dev.run('shell','dumpsys','package',application,timeout=10)
    return permission_record(data)


def stock_deny_target(tree, windows, activities, screen):
    root = tree.find('./node')
    owner = root.get('package') if root is not None else None
    focused = focused_display_owners(windows)
    resumed = top_resumed_owners(activities)
    # Fresh known permission-controller screen and no rival focused window.
    if owner not in CTRL or (focused and focused!={owner}) or (not focused and resumed!={owner}):
        return None
    candidates = [n for n in root.iter('node') if n.get('package')==owner
                  and n.get('resource-id') in {pkg+':id/permission_deny_button' for pkg in CTRL}
                  and n.get('class')=='android.widget.Button' and n.get('enabled')=='true'
                  and n.get('clickable')=='true' and visible_rect(n,screen)]
    return candidates[0] if len(candidates)==1 else None


def deny_native_bluetooth(device):
    def locate():
        windows = device.lab_output('shell','dumpsys','window','displays') or ''
        activity = device.lab_output('shell','dumpsys','activity','activities') or ''
        try:
            tree = device.fresh_ui_tree('/data/local/tmp/maker032-permission.xml')
        except (subprocess.SubprocessError,ET.ParseError):
            return None
        return stock_deny_target(tree,windows,activity,device.screen)
    selected = link.wait('Exact stock Android permission dialog deny not visible',locate,30)
    confirm = locate()
    assert confirm is not None and confirm.attrib==selected.attrib,'Stock deny action changed before tap'
    device.click(confirm)


DENIAL_TEXT = 'Permiso de Bluetooth no concedido.'


def denial_return(nodes, package, screen):
    visible = [n for n in nodes if n.get('package')==package and visible_rect(n,screen)]
    texts = {n.get('text') for n in visible}
    if {'Link Bluetooth',DENIAL_TEXT} <= texts:
        matches = [n for n in visible if n.get('resource-id')=='android:id/button1' and
                   n.get('text')=='Aceptar' and n.get('class')=='android.widget.Button' and
                   n.get('enabled')=='true' and n.get('clickable')=='true']
        return ('exact-denial-dialog',matches[0]) if len(matches)==1 else None
    toolbar = [n for n in visible if (n.get('text')=='Menú del juego' or n.get('content-desc')=='Menú del juego')
               and n.get('enabled')=='true' and n.get('clickable')=='true']
    return ('direct-return-to-solo',None) if len(toolbar)==1 else None


def verify_denied_return(device, application):
    def decided():
        granted,flags = permission_state(device,application)
        assert not granted,'Stock denial granted Bluetooth unexpectedly'
        return 'USER_SET' in flags
    link.wait('Android PackageManager did not record an explicit denied Bluetooth choice',decided,22)

    def inspect():
        foreground,nodes = device.foreground()
        if foreground not in ('player-direct','player-owned-other-window'):
            return None
        return denial_return(nodes,application,device.screen)
    state, target = link.wait('Neither solo toolbar nor exact Player Bluetooth denial indication returned',inspect,25)
    # The request callback may run while the Activity is paused; its
    # optional informational AlertDialog is never the denial oracle.
    if state=='exact-denial-dialog':
        again = inspect()
        assert again is not None and again[0]==state and again[1].attrib==target.attrib
        device.click(again[1])
    device.wait_toolbar()
    device.expect_phase('blue')
    assert decided(),'Bluetooth denial was not preserved on return to the game'
    print(f'PASS stock Android Bluetooth denial (denied + USER_SET), {state}, and authored solo frame preserved',flush=True)


def opt_out_quick_resume(device):
    device.saves()
    device.save_action('Desactivar reanudación')
    # DirectActivity.showPartidas persists the preference and reopens
    # Partidas immediately. Verify its alternate action in the new modal,
    # rather than waiting for a covered toolbar to open it a second time.
    device.save_action('Activar reanudación',tap=False)


def run(args):
    assert os.getenv('RUNNER_ENVIRONMENT') == 'github-hosted' and args.disposable_avd
    assert args.serial == 'emulator-5558' and os.access('/dev/kvm', os.R_OK | os.W_OK)
    d = Api35Player(args.adb, args.serial)
    for prop, value in (('ro.kernel.qemu','1'), ('sys.boot_completed','1'), ('ro.build.version.sdk','35')):
        assert d.run('shell','getprop',prop) == value
    assert not re.search(r'(?m)^package:app\.gbamaker\.(maker|game\.)',
                         d.run('shell','pm','list','packages','app.gbamaker'))
    maker_pkg = re.escape(link.MAKER)
    first_maker = app_id(args, args.old, maker_pkg, ('32','0.1.31'))
    next_maker = app_id(args, args.new, maker_pkg, ('33','0.1.32'))
    assert first_maker[1] == next_maker[1] and BLUETOOTH not in next_maker[3]
    d.run('shell','svc','wifi','disable')
    d.run('shell','svc','data','disable')
    d.run('shell','wm','size','400x720')
    d.run('shell','wm','density','160')
    d.wake()
    m = Maker(args.adb, args.serial)
    m.screen = (400,720)
    with tempfile.TemporaryDirectory(prefix='maker032-consent-') as temp:
        temp = Path(temp)
        cart = temp / 'MakerPermissionUpgradeSynthetic.gba'
        cart.write_bytes(resume.fixture_rom())
        staged, remote = '/data/local/tmp/maker032-consent.gba', '/sdcard/Download/' + cart.name
        original, regenerated = temp / 'original.apk', temp / 'regenerated.apk'
        try:
            d.run('push',str(cart),staged)
            d.run('shell','mkdir','-p','/sdcard/Download')
            d.run('shell',f'test ! -e {shlex.quote(remote)} && cp {staged} {shlex.quote(remote)}')
            remote_sha = d.run('shell','sha256sum',remote,timeout=8).split()[0]
            assert remote_sha == hashlib.sha256(cart.read_bytes()).hexdigest()
            assert 'Success' in d.run('install','--no-streaming',str(args.old),timeout=90)
            m.open_maker()
            cover.import_fixture(m,cart.name)
            m.tap('Crear APK')
            m.exported(original)
            p1 = app_id(args,original,link.GAME,('32','0.1.31'))
            app, signer, labels, perms = p1
            assert len(labels) == 1 and BLUETOOTH not in perms
            assert 'Success' in d.run('install','--no-streaming',str(original),timeout=90)
            d.open(app)
            d.screen = d.viewport()
            d.expect_phase('red')
            d.run('shell','input','keyevent','KEYCODE_X')
            d.expect_phase('blue')
            d.saves()
            d.save_action('Guardar rápido')
            d.expect_phase('blue')
            opt_out_quick_resume(d)
            print('PASS Maker 0.1.31 generated Player; real quick save and opt-out committed',flush=True)

            assert 'Success' in d.run('install','-r','--no-streaming',str(args.new),timeout=90)
            maker_version = d.run('shell','dumpsys','package',link.MAKER,timeout=10)
            assert re.search(r'(?m)^\s*versionCode=33\b',maker_version), 'Maker upgrade not confirmed by PackageManager'
            print('PASS Android installed Maker versionCode 33 in place before history regeneration',flush=True)
            m.open_maker()
            m.click(m.history(labels[0],app,'Regenerar APK'))
            m.exported(regenerated)
            p2 = app_id(args,regenerated,link.GAME,('33','0.1.32'))
            assert p2[:3] == (app,signer,labels) and BLUETOOTH in p2[3], 'Identity or permission drift'
            with zipfile.ZipFile(regenerated) as z:
                names = [n for n in z.namelist() if n.endswith('.gba')]
                assert len(names) == 1 and z.read(names[0]) == cart.read_bytes()
            assert 'Success' in d.run('install','-r','--no-streaming',str(regenerated),timeout=90)
            d.open(app)
            d.screen = d.viewport()
            d.expect_phase('red')
            assert permission_state(d,app)[0] is False, 'Bluetooth acquired permission before any action'
            d.saves()
            d.save_action('Activar reanudación',tap=False)
            d.save_action('Cargar rápido')
            d.expect_phase('blue')
            print('PASS Maker history regeneration and signed 32→33 update keep package, signer, quick save and preference',flush=True)

            def action(*labels):
                return link.ui(d,lambda ns:dual.lab.find_node(ns,app,*labels,actionable=True),
                               'Player action not visible')
            def consent():
                d.click(d.wait_toolbar())
                d.click(action('Bluetooth','Link Bluetooth experimental'))
                return action('Volver')
            d.click(consent())
            d.wait_toolbar()
            granted,flags = permission_state(d,app)
            assert not granted and 'USER_SET' not in flags,'App rationale dismissal mutated Android permission decision'
            consent()
            d.click(action('Continuar'))
            deny_native_bluetooth(d)
            verify_denied_return(d,app)

        finally:
            d.run('shell','rm','-f','--',remote,staged,timeout=10)


def self_test():
    assert resume.fixture_rom() and len(resume.fixture_rom()) == 512
    assert history.history_action is not None and dual.lab.find_node is not None
    assert resume.phase(resume.test_image((0,0,255),(0,255,0))) == 'blue'
    docs = 'com.google.android.documentsui'
    install = 'com.android.packageinstaller'
    resumed = 'topResumedActivity=ActivityRecord{aabb u0 '+docs+'/com.android.documentsui.picker.PickActivity t12}'
    active = 'mCurrentFocus=null\n mCurrentFocus=Window{aabb u0 '+docs+'/.PickActivity}'
    absent = 'mCurrentFocus=null'
    foreign = 'mCurrentFocus=Window{ccdd u0 '+install+'/.PackageInstallerActivity}'
    button = ('<node package="'+docs+'" resource-id="com.google.android.documentsui:id/button_save"'
              ' class="android.widget.Button" enabled="true" clickable="true" text="Save" bounds="[222,40][390,120]" />')
    def tree(*children, owner=docs):
        return ET.fromstring('<hierarchy><node package="'+owner+'">'+''.join(children)+'</node></hierarchy>')
    def picked(t, w, a):
        return save_target(t,w,a,(400,720))[0] is not None
    assert picked(tree(button),active,resumed)
    assert picked(tree(button),absent,resumed)
    assert picked(tree(button),'',resumed)
    assert not picked(tree(button),foreign,resumed)
    assert not picked(tree(button),active+'\n'+foreign,resumed)
    assert not picked(tree(button),absent,'mResumedActivity=null')
    assert not picked(tree(button),absent,resumed.replace('topResumedActivity','LastPausedActivity'))
    assert not picked(tree(button),absent,resumed.replace(docs,install))
    assert not picked(tree(button,owner=install),absent,resumed)
    assert not picked(tree(button,button),active,resumed)
    assert not picked(tree(button.replace('Save','Replace')),active,resumed)
    assert not picked(tree(button.replace('[390,120]','[401,120]')),active,resumed)
    assert not picked(tree(button.replace('enabled="true"','enabled="false"')),active,resumed)
    print('PASS SAF API35 focus, owned control, installer/intermediate, stale and clipping contrasts')
    app = 'app.gbamaker.game.g0123456789abcdef'
    resumed_game = 'topResumedActivity=ActivityRecord{aabb u0 '+app+'/com.gitsnup.mgbaandroid.DirectActivity t12}'
    window_game = 'mCurrentFocus=Window{aabb u0 '+app+'/com.gitsnup.mgbaandroid.DirectActivity}'
    modal_window = 'mCurrentFocus=Window{aabb u0 ImmersiveModeConfirmation}'
    player = [ET.Element('node',{'package':app,'text':'Menú del juego'})]
    system = [ET.Element('node',{'package':'com.android.systemui'})]
    f = lambda rows,activity,nodes:player_focus_state(rows,activity,nodes,app)
    assert f([absent,window_game],resumed_game,player)=='player-direct'
    assert f([absent],resumed_game,player)=='player-direct'
    assert f([absent],resumed_game,[])=='unavailable'
    assert f([absent],resumed_game,system)=='unavailable'
    assert f([window_game],resumed,player)=='unavailable'
    assert f([foreign],resumed_game,player)=='other-window'
    assert f([window_game,foreign],resumed_game,player)=='other-window'
    assert f([window_game+'\n'+foreign],resumed_game,player)=='other-window'
    assert f([modal_window],resumed_game,system)=='immersive-confirmation'
    assert f([modal_window],resumed,system)=='other-window'
    assert not dual.fullscreen_prompt(system,(720,400))
    class ResumeModal:
        state = 'game'
        proof = False
        def saves(self):
            assert self.state == 'game', 'toolbar is hidden by a Player modal'
            self.state = 'Partidas:on'
        def save_action(self,label,*,tap=True):
            if label == 'Desactivar reanudación':
                assert tap and self.state == 'Partidas:on'
                self.state = 'Partidas:off'
            elif label == 'Activar reanudación':
                assert not tap and self.state == 'Partidas:off'
                self.proof = True
            else:
                raise AssertionError('Unexpected action')
    modal = ResumeModal()
    opt_out_quick_resume(modal)
    assert modal.proof
    try:
        modal.saves()
    except AssertionError:
        pass
    else:
        raise AssertionError('Extra open must not reach covered toolbar')
    print('PASS reopened Partidas is verified without touching its hidden toolbar')
    own = link.MAKER
    foreground = 'topResumedActivity=ActivityRecord{aabb u0 '+own+'/.MakerActivity t12}'
    focus = 'mCurrentFocus=Window{aabb u0 '+own+'/.MakerActivity}'
    name = 'Test Game'
    expected = app
    def history_tree(*, row=True, wrong=False, clipped=False, modal=False):
        row_xml = (f'<node package="{own}"><node package="{own}" text="{name}" bounds="[30,410][120,448]" />'
                   f'<node package="{own}" text="{expected if not wrong else expected+"0"}" bounds="[30,450][155,485]" />'
                   f'<node package="{own}" class="android.widget.ImageButton" enabled="true" clickable="true"'
                   f' content-desc="Regenerar APK: {name}" bounds="{("[185,700][235,750]" if clipped else "[185,412][235,460]")}" />'
                   '</node>') if row else ''
        heading = 'Permiso' if modal else '2. Tu APK'
        return ET.fromstring(f'<hierarchy><node package="{own}"><node package="{own}" class="android.widget.ScrollView"'
            f' scrollable="true" bounds="[0,20][400,690]"><node package="{own}">'
            f'<node package="{own}" text="{heading}" bounds="[10,90][240,132]" />'
            f'{row_xml}</node></node></node></hierarchy>')
    def probe(t, w=focus, a=foreground):
        return history_probe(t,w,a,name,expected,'Regenerar APK',(400,720))
    assert probe(history_tree())[0] is not None
    assert probe(history_tree(),absent)[0] is not None
    assert probe(history_tree(row=False))[1] == (0,20,400,690)
    assert probe(history_tree(),foreign)[:2] == (None,None)
    assert probe(history_tree(),focus,resumed)[:2] == (None,None)
    assert probe(history_tree(modal=True))[:2] == (None,None)
    assert probe(history_tree(wrong=True))[0] is None
    assert probe(history_tree(clipped=True))[0] is None
    print('PASS Maker history exact identity with owned foreground, scoped scroll and blocked wrong row/window')
    untouched = BLUETOOTH+': granted=false, flags=[ USER_SENSITIVE_WHEN_DENIED ]'
    denied = BLUETOOTH+': granted=false, flags=[ USER_SET|USER_SENSITIVE_WHEN_DENIED ]'
    assert permission_record(untouched)==(False,{'USER_SENSITIVE_WHEN_DENIED'})
    assert permission_record(denied)==(False,{'USER_SET','USER_SENSITIVE_WHEN_DENIED'})
    assert permission_record(denied.replace('false','true'))[0]
    for raw in ('',denied+'\n'+denied,denied.replace('flags=','unknown=')):
        try:
            permission_record(raw)
        except AssertionError:
            pass
        else:
            raise AssertionError('Missing/ambiguous authoritative grant record was accepted')
    ctrl = 'com.android.permissioncontroller'
    system_focus = f'mCurrentFocus=Window{{4422 u0 {ctrl}/.GrantPermissionsActivity}}'
    system_resumed = f'topResumedActivity=ActivityRecord{{aacc u0 {ctrl}/.GrantPermissionsActivity t5}}'
    def permission_tree(button='permission_deny_button', owner=ctrl):
        return tree((f'<node package="{owner}" resource-id="{ctrl}:id/{button}" class="android.widget.Button"'
                     ' enabled="true" clickable="true" bounds="[24,108][143,166]" />'),owner=owner)
    screen = (720,400)
    assert stock_deny_target(permission_tree(),system_focus,'',screen) is not None
    assert stock_deny_target(permission_tree(),absent,system_resumed,screen) is not None
    google_ctrl = 'com.google.android.permissioncontroller'
    assert stock_deny_target(permission_tree(owner=google_ctrl),system_focus.replace(ctrl,google_ctrl),'',screen) is not None
    assert stock_deny_target(permission_tree(),absent,'',screen) is None
    assert stock_deny_target(permission_tree(),foreign,system_resumed,screen) is None
    assert stock_deny_target(permission_tree('permission_allow_button'),system_focus,'',screen) is None
    assert stock_deny_target(permission_tree(owner=app),system_focus,'',screen) is None
    def game_node(text,**extras):
        return ET.Element('node',dict({'package':app,'text':text,'bounds':'[24,108][143,166]'},**extras))
    accept = game_node('Aceptar',**{'resource-id':'android:id/button1','class':'android.widget.Button',
                                    'enabled':'true','clickable':'true'})
    assert denial_return([accept],app,screen) is None
    assert denial_return([game_node('Link Bluetooth'),game_node(DENIAL_TEXT),accept],app,screen)[0]=='exact-denial-dialog'
    assert denial_return([game_node('Menú del juego',enabled='true',clickable='true')],app,screen)==('direct-return-to-solo',None)
    print('PASS stock-only permission deny, explicit USER_SET decision, optional exact notice and solo-return controls')
    print('PASS API35 Player focus, rotated viewport helpers, foreign-window and exact tutorial gating; no Android execution')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--old',type=Path)
    parser.add_argument('--new',type=Path)
    parser.add_argument('--adb',default='adb')
    parser.add_argument('--aapt2',default='aapt2')
    parser.add_argument('--apksigner',default='apksigner')
    parser.add_argument('--serial')
    parser.add_argument('--disposable-avd',action='store_true')
    parser.add_argument('--self-test',action='store_true')
    args = parser.parse_args()
    if args.self_test:
        self_test()
    else:
        run(args)
