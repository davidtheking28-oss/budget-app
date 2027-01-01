import glob, json, os
for path in sorted(glob.glob(os.path.expanduser("~/Library/Logs/DiagnosticReports/**/ShekelShekel*.ips"), recursive=True)):
    body = json.loads(open(path).read().split("\n", 1)[1])
    print("CRASH", os.path.basename(path), body.get("exception"), body.get("termination"), body.get("asi"))
    images = body["usedImages"]
    threads = [body["threads"][body["faultingThread"]]["frames"], body.get("lastExceptionBacktrace", [])]
    for frames in threads:
        for frame in frames[:45]:
            print("CRASH  ", images[frame["imageIndex"]].get("name"), frame.get("symbol"), frame.get("sourceFile"), frame.get("sourceLine"))
        print("CRASH  --")
