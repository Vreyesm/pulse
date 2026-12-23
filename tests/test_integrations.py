import importlib.util
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import time
import unittest
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from integrations import agent_kind, hermes_snapshot, docker_snapshot
spec=importlib.util.spec_from_file_location('collector',Path(__file__).resolve().parents[1]/'docker-collector.py')
collector=importlib.util.module_from_spec(spec)
spec.loader.exec_module(collector)

class IntegrationsTest(unittest.TestCase):
    def test_agent_identity_does_not_match_prompts_or_install_path(self):
        self.assertEqual(agent_kind('hermes','/x/python3',[]),'Hermes')
        self.assertEqual(agent_kind('python','/x/python3',['python','-m','hermes_cli']),'Hermes')
        self.assertIsNone(agent_kind('python','/home/u/.hermes/tools/python3',['python','/tmp/script.py','codex']))
        self.assertIsNone(agent_kind('node','/usr/bin/node',['node','/tmp/tool.js','hermes']))
    def test_hermes_missing_and_schema_failure(self):
        with tempfile.TemporaryDirectory() as home:
            self.assertEqual(hermes_snapshot(home)['status'],'unavailable')
            sqlite3.connect(Path(home)/'state.db').close()
            self.assertEqual(hermes_snapshot(home)['status'],'unavailable')
    def test_docker_parser_running_and_stopped(self):
        containers=[dict(ID='abcdef123456789',Names='web',Image='nginx',State='running',Status='Up'),dict(ID='dead',Names='old',Image='redis',State='exited',Status='Exited')]
        stats=[dict(ID='abcdef123456789',CPUPerc='125.5%',MemUsage='10MiB / 1GiB',MemPerc='1.00%')]
        with patch.object(collector,'query',side_effect=[containers,stats]):
            result=collector.snapshot()
        self.assertEqual(result['containers'][0]['cpu'],125.5)
        self.assertIsNone(result['containers'][1]['cpu'])
        self.assertIsNone(result['containers'][1]['memory'])
    def test_docker_missing_stale_and_valid(self):
        with patch('integrations.Path.read_text',side_effect=FileNotFoundError):
            self.assertEqual(docker_snapshot()['status'],'setup')
        with patch('integrations.Path.read_text',return_value=json.dumps(dict(status='ok',timestamp=time.time()-40,containers=[]))):
            self.assertEqual(docker_snapshot()['status'],'unavailable')
        with patch('integrations.Path.read_text',return_value=json.dumps(dict(status='ok',timestamp=time.time(),containers=[]))):
            self.assertEqual(docker_snapshot()['status'],'ok')

if __name__=='__main__':
    unittest.main()
