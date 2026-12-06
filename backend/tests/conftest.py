import os
import tempfile

os.environ["NEXORA_DB"] = os.path.join(tempfile.mkdtemp(), "test.db")
