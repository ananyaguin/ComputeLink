package com.computelink.controller;

import com.computelink.domain.JobAsset;
import com.computelink.dto.Wire;
import com.computelink.service.AssetService;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
public class AssetController {

    private final AssetService assets;

    public AssetController(AssetService assets) {
        this.assets = assets;
    }

    @PostMapping(path = "/api/sessions/{sessionId}/assets", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Wire.AssetView upload(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @RequestParam("file") MultipartFile file,
            @RequestParam("kind") String kind
    ) {
        return assets.upload(sessionId, masterToken, file, kind);
    }

    @GetMapping("/api/assets/{assetId}/meta")
    public Wire.AssetView meta(
            @PathVariable String assetId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return assets.get(assetId, masterToken);
    }

    @GetMapping("/api/assets/{assetId}")
    public ResponseEntity<Resource> download(
            @PathVariable String assetId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @RequestHeader(value = "X-Worker-Id", required = false) String workerId,
            @RequestHeader(value = "X-Worker-Token", required = false) String workerToken
    ) {
        Resource resource;
        JobAsset asset = assets.require(assetId);
        if (workerId != null && workerToken != null) {
            resource = assets.openForWorker(assetId, workerId, workerToken);
        } else {
            resource = assets.openForMaster(assetId, masterToken);
        }
        return ResponseEntity.ok()
                .contentType(assets.mediaType(asset))
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + asset.getOriginalName() + "\"")
                .body(resource);
    }
}
