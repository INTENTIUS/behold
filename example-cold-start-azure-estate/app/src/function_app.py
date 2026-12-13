import json
import logging
import os

import azure.functions as func

app = func.FunctionApp()


@app.service_bus_topic_trigger(
    arg_name="message",
    subscription_name="orders-handler",
    topic_name="order-events",
    connection="ORDERS_BUS",
)
def handle(message: func.ServiceBusMessage):
    logging.info(json.dumps({"table": os.environ["ORDERS_TABLE"], "bytes": len(message.get_body())}))
