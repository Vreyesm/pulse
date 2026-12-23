import sys
from pathlib import Path
import time
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from integrations import DockerMonitor,docker_memory_bytes

class DockerHistoryTest(unittest.TestCase):
    def sample(self,t,identity='a',cpu=1,memory='22MiB / 7GiB'):
        return dict(status='ok',timestamp=t,containers=[dict(id=identity,cpu=cpu,memory=memory)])
    def test_units(self):
        self.assertEqual(docker_memory_bytes('1.5GiB / 8GiB'),1.5*1024**3)
        self.assertEqual(docker_memory_bytes('20MB / 1GB'),20_000_000)
        self.assertEqual(docker_memory_bytes('0B / 1GiB'),0)
        self.assertIsNone(docker_memory_bytes(None))
        self.assertIsNone(docker_memory_bytes('invalid'))
    def test_deduplicate_and_keep_separate_containers(self):
        m=DockerMonitor();now=time.time()
        m.record(self.sample(now));m.record(self.sample(now));m.record(self.sample(now+7,'b',cpu=125))
        h=m.snapshot()['history']
        self.assertEqual(len(h['a']),1)
        self.assertEqual(h['a'][0]['memory'],22*1024**2)
        self.assertEqual(h['b'][0]['cpu'],125)
    def test_stopped_sample_is_gap_and_error_keeps_history(self):
        m=DockerMonitor();now=time.time()
        m.record(self.sample(now));m.record(self.sample(now+7,cpu=None,memory=None))
        m.record(dict(status='unavailable',containers=[]))
        h=m.snapshot()['history']['a']
        self.assertEqual(len(h),2)
        self.assertIsNone(h[1]['cpu']);self.assertIsNone(h[1]['memory'])
    def test_expire_old_history(self):
        m=DockerMonitor();now=time.time()
        m.record(self.sample(now-1801,'old'));m.record(self.sample(now,'new'))
        self.assertNotIn('old',m.snapshot()['history'])
        self.assertIn('new',m.snapshot()['history'])

if __name__=='__main__':unittest.main()
