foreach ($TaskName in @("WhatsAppRewind", "WhatsAppMessageLogger")) {
    Write-Host "Unregistering '$TaskName' task..."
    try {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Write-Host "Task successfully unregistered."
    } catch {
        Write-Warning "Task not found or failed to unregister: $_"
    }
}
