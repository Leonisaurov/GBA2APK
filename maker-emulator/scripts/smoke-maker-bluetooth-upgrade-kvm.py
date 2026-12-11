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


class Maker(history.Device):
    def submit_android28_save(self):
        # On API35 use the visible positive DocumentsUI control, not legacy Enter.
        n = self.finds(self.is_save_button, label='Android 35 DocumentsUI Save')
        assert self.current_focus() == 'documentsui'
        self.click(n)


def app_id(args, apk, expected_package, version):
    package, code, name, labels, _ = history.app_identity(args.aapt2, apk)
    assert re.fullmatch(expected_package, package) and (code, name) == version
    signer = history.app_signer(args.apksigner, apk)
    perms = subprocess.check_output([args.aapt2, 'dump', 'permissions', str(apk)], text=True, timeout=15)
    return package, signer, labels, perms


def permission_state(dev, application):
    data = dev.run('shell', 'dumpsys', 'package', application, timeout=10)
    values = re.findall(r'(?m)^\s*'+re.escape(BLUETOOTH)+r': granted=(true|false)\b', data)
    assert len(values) == 1, 'No unique installed runtime permission entry'
    return values[0] == 'true'


def run(args):
    assert os.getenv('RUNNER_ENVIRONMENT') == 'github-hosted' and args.disposable_avd
    assert args.serial == 'emulator-5558' and os.access('/dev/kvm', os.R_OK | os.W_OK)
    d = resume.Device(args.adb, args.serial)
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
            d.saves()
            d.save_action('Desactivar reanudación')
            d.saves()
            d.save_action('Activar reanudación',tap=False)
            print('PASS Maker 0.1.31 generated Player; real quick save and opt-out committed',flush=True)

            assert 'Success' in d.run('install','-r','--no-streaming',str(args.new),timeout=90)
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
            assert not permission_state(d,app), 'Bluetooth acquired permission before any action'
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
            assert not permission_state(d,app), 'Dismissal granted permission'
            consent()
            d.click(action('Continuar'))
            deny = m.finds(lambda n:n.get('package') in CTRL and
                           n.get('resource-id','').endswith(':id/permission_deny_button') and
                           n.get('enabled')=='true' and n.get('clickable')=='true',
                           label='stock Android Nearby devices denial')
            m.click(deny)
            d.click(action('Aceptar'))
            d.expect_phase('blue')
            assert not permission_state(d,app), 'Stock permission denial did not persist'
            print('PASS Bluetooth experimental UI is explicit; cancel and genuine Android denial preserve solo state',flush=True)
        finally:
            d.run('shell','rm','-f','--',remote,staged,timeout=10)


def self_test():
    assert resume.fixture_rom() and len(resume.fixture_rom()) == 512
    assert history.history_action is not None and dual.lab.find_node is not None
    assert resume.phase(resume.test_image((0,0,255),(0,255,0))) == 'blue'
    print('PASS linked host helpers; no Android execution')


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
