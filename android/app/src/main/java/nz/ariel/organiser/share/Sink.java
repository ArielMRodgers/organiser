package nz.ariel.organiser.share;

import com.getcapacitor.JSObject;

/** Where every link reports what it sees; SharePlugin forwards each call to the web side as an event. */
interface Sink {
    void found(String peerId, String link, JSObject advert, boolean wifi);
    void lost(String peerId, String link);
    void incoming(String connId, String link);
    void data(String connId, byte[] bytes);
    void closed(String connId);
    /** A link started, failed or recovered, so what links() reports has changed. */
    void linksChanged();
}
