import json
from lumina.io.motion_bro import catalog

def test_pack_paths_and_unsupported(tmp_path):
    pack=tmp_path/'Pack';pack.mkdir()
    (pack/'sound.wav').write_bytes(b'example')
    (pack/'script.jsxbin').write_bytes(b'never execute')
    outside=tmp_path/'outside.wav';outside.write_bytes(b'outside')
    (pack/'pack.json').write_text(json.dumps({'packName':'Test','categories':[{'type':'category','name':'Whoosh','children':[
      {'name':'Sound','path':str(pack/'sound.wav'),'type':'wav'},
      {'name':'Script','path':str(pack/'script.jsxbin'),'type':'jsxbin'},
      {'name':'Outside','path':'../outside.wav','type':'wav'},
      {'name':'Moved','path':'Z:/old/Pack/sound.wav','type':'wav'}]}]}))
    r=catalog(str(tmp_path));a,b,c,d=r['items']
    assert a['supported'] and a['category']=='Whoosh'
    assert not b['supported'] and not c['supported']
    assert d['supported'] and d['path']==str(pack/'sound.wav')

def test_missing_manifest(tmp_path):
    assert catalog(str(tmp_path))['warnings']
