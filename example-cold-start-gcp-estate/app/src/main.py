import base64
import json
import os

import functions_framework


@functions_framework.cloud_event
def handle(cloud_event):
    message = cloud_event.data.get("message", {})
    body = base64.b64decode(message.get("data", "")).decode("utf-8", "replace")
    print(json.dumps({"database": os.environ["ORDERS_DB"], "body": body}))
