import subprocess
import sys
import logging
from pathlib import Path

folder = Path(__file__).resolve().parent

log_folder = folder / "data" / "logs"
log_folder.mkdir(parents=True, exist_ok=True)

logging.basicConfig(
    filename=log_folder / "pipeline.log",
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(message)s"
)

scripts = [
    "extract.py",
    "transform.py",
    "validate.py",
    "load.py"
]

logging.info("Pipeline started")

for script in scripts:
    print(f"Running {script}...", flush=True)
    logging.info(f"Running {script}")

    try:
        subprocess.run(
            [sys.executable, str(folder / script)],
            check=True
        )
        logging.info(f"{script} completed successfully")

    except subprocess.CalledProcessError as error:
        logging.error(f"{script} failed: {error}")
        sys.exit(1)

logging.info("Pipeline completed successfully")
print("ETL pipeline completed successfully!")