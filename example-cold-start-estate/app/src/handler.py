import json
import os


def handle(event, context):
    records = event.get("Records", [])
    print(json.dumps({"table": os.environ["ORDERS_TABLE"], "records": len(records)}))
    return {"accepted": len(records)}
