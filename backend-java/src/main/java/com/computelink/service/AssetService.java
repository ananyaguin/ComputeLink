package com.computelink.service;

import com.computelink.domain.Job;
import com.computelink.domain.JobAsset;
import com.computelink.domain.Session;
import com.computelink.domain.Worker;
import com.computelink.dto.Wire;
import com.computelink.repository.JobAssetRepository;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Set;
import javax.imageio.ImageIO;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AssetService {

    private static final long MAX_IMAGE_BYTES = 8L * 1024 * 1024;
    private static final long MAX_VIDEO_BYTES = 40L * 1024 * 1024;
    private static final Set<String> IMAGE_TYPES = Set.of("image/png", "image/jpeg", "image/jpg", "image/webp");
    private static final Set<String> VIDEO_TYPES = Set.of("video/mp4", "video/webm", "video/quicktime");

    private final CoordinatorKit kit;
    private final JobAssetRepository assets;
    private final Path root;

    public AssetService(
            CoordinatorKit kit,
            JobAssetRepository assets,
            @Value("${computelink.asset-dir:./data/assets}") String assetDir
    ) {
        this.kit = kit;
        this.assets = assets;
        this.root = Path.of(assetDir).toAbsolutePath().normalize();
    }

    @Transactional
    public Wire.AssetView upload(String sessionId, String masterToken, MultipartFile file, String kind) {
        Session session = kit.requireMaster(sessionId, masterToken);
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "file is required");
        }
        String normalized = kind == null ? "" : kind.trim().toLowerCase(Locale.ROOT);
        String assetKind;
        long max;
        if ("image".equals(normalized) || JobAsset.INPUT_IMAGE.equals(normalized)) {
            assetKind = JobAsset.INPUT_IMAGE;
            max = MAX_IMAGE_BYTES;
        } else if ("video".equals(normalized) || JobAsset.INPUT_VIDEO.equals(normalized)) {
            assetKind = JobAsset.INPUT_VIDEO;
            max = MAX_VIDEO_BYTES;
        } else {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "kind must be image or video");
        }
        if (file.getSize() > max) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "file exceeds the size limit");
        }
        String contentType = file.getContentType() == null ? "application/octet-stream" : file.getContentType().toLowerCase(Locale.ROOT);
        if (JobAsset.INPUT_IMAGE.equals(assetKind) && !IMAGE_TYPES.contains(contentType)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "supported image types: png, jpeg, webp");
        }
        if (JobAsset.INPUT_VIDEO.equals(assetKind) && !VIDEO_TYPES.contains(contentType)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "supported video types: mp4, webm, quicktime");
        }
        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "could not read uploaded file");
        }
        Integer width = null;
        Integer height = null;
        if (JobAsset.INPUT_IMAGE.equals(assetKind)) {
            try {
                BufferedImage image = ImageIO.read(new ByteArrayInputStream(bytes));
                if (image == null) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "could not decode the image");
                }
                width = image.getWidth();
                height = image.getHeight();
                if (width < 16 || height < 16 || width > 4096 || height > 4096) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "image dimensions must be between 16 and 4096");
                }
            } catch (IOException exception) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "could not decode the image");
            }
        }
        String id = kit.newId();
        Path dir = root.resolve(session.getId());
        try {
            Files.createDirectories(dir);
            Path path = dir.resolve(id + extension(contentType, file.getOriginalFilename()));
            Files.write(path, bytes);
            JobAsset asset = new JobAsset();
            asset.setId(id);
            asset.setSession(session);
            asset.setKind(assetKind);
            asset.setContentType(contentType);
            asset.setByteSize(bytes.length);
            asset.setStoragePath(path.toString());
            asset.setChecksum(sha256(bytes));
            asset.setOriginalName(cleanName(file.getOriginalFilename()));
            asset.setWidth(width);
            asset.setHeight(height);
            asset.setCreatedAt(kit.now());
            assets.save(asset);
            return view(asset);
        } catch (IOException exception) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "could not store uploaded file");
        }
    }

    @Transactional
    public void attach(Job job, String assetId) {
        if (assetId == null || assetId.isBlank()) {
            return;
        }
        JobAsset asset = assets.findByIdAndSession_Id(assetId, job.getSession().getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "asset not found"));
        if (asset.getJob() != null && !asset.getJob().getId().equals(job.getId())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "asset already attached to another job");
        }
        asset.setJob(job);
        assets.save(asset);
    }

    @Transactional(readOnly = true)
    public JobAsset requireForJob(Job job, String expectedKind) {
        return assets.findByJob_IdOrderByCreatedAtAsc(job.getId()).stream()
                .filter(asset -> expectedKind.equals(asset.getKind()))
                .findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "job is missing its input file"));
    }

    @Transactional(readOnly = true)
    public BufferedImage loadImage(JobAsset asset) {
        try {
            BufferedImage image = ImageIO.read(Path.of(asset.getStoragePath()).toFile());
            if (image == null) {
                throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "stored image is unreadable");
            }
            return image;
        } catch (IOException exception) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "stored image is unreadable");
        }
    }

    @Transactional(readOnly = true)
    public Resource openForWorker(String assetId, String workerId, String workerToken) {
        Worker worker = kit.requireWorker(workerId, workerToken);
        JobAsset asset = assets.findById(assetId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "asset not found"));
        if (!asset.getSession().getId().equals(worker.getSession().getId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "asset is in another session");
        }
        Path path = Path.of(asset.getStoragePath());
        if (!Files.isRegularFile(path)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "asset file missing");
        }
        return new FileSystemResource(path);
    }

    @Transactional(readOnly = true)
    public Resource openForMaster(String assetId, String masterToken) {
        JobAsset asset = assets.findById(assetId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "asset not found"));
        kit.requireMaster(asset.getSession().getId(), masterToken);
        Path path = Path.of(asset.getStoragePath());
        if (!Files.isRegularFile(path)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "asset file missing");
        }
        return new FileSystemResource(path);
    }

    @Transactional(readOnly = true)
    public Wire.AssetView get(String assetId, String masterToken) {
        JobAsset asset = assets.findById(assetId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "asset not found"));
        kit.requireMaster(asset.getSession().getId(), masterToken);
        return view(asset);
    }

    public MediaType mediaType(JobAsset asset) {
        try {
            return MediaType.parseMediaType(asset.getContentType());
        } catch (Exception exception) {
            return MediaType.APPLICATION_OCTET_STREAM;
        }
    }

    public Wire.AssetView view(JobAsset asset) {
        return new Wire.AssetView(
                asset.getId(),
                asset.getJob() == null ? null : asset.getJob().getId(),
                asset.getSession().getId(),
                asset.getKind(),
                asset.getContentType(),
                asset.getByteSize(),
                asset.getOriginalName(),
                asset.getWidth(),
                asset.getHeight(),
                asset.getDurationMs(),
                kit.iso(asset.getCreatedAt())
        );
    }

    public JobAsset require(String assetId) {
        return assets.findById(assetId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "asset not found"));
    }

    public void writeBytes(JobAsset asset, byte[] bytes) {
        try {
            Path path = Path.of(asset.getStoragePath());
            Files.createDirectories(path.getParent());
            Files.write(path, bytes);
            asset.setByteSize(bytes.length);
            asset.setChecksum(sha256(bytes));
            assets.save(asset);
        } catch (IOException exception) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "could not write asset");
        }
    }

    @Transactional
    public JobAsset storeOutput(Job job, String kind, String contentType, byte[] bytes, String name, Integer width, Integer height) {
        String id = kit.newId();
        Path dir = root.resolve(job.getSession().getId());
        try {
            Files.createDirectories(dir);
            Path path = dir.resolve(id + extension(contentType, name));
            Files.write(path, bytes);
            JobAsset asset = new JobAsset();
            asset.setId(id);
            asset.setJob(job);
            asset.setSession(job.getSession());
            asset.setKind(kind);
            asset.setContentType(contentType);
            asset.setByteSize(bytes.length);
            asset.setStoragePath(path.toString());
            asset.setChecksum(sha256(bytes));
            asset.setOriginalName(cleanName(name));
            asset.setWidth(width);
            asset.setHeight(height);
            asset.setCreatedAt(kit.now());
            return assets.save(asset);
        } catch (IOException exception) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "could not store output");
        }
    }

    private static String sha256(byte[] bytes) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(bytes));
        } catch (Exception exception) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "checksum failed");
        }
    }

    private static String cleanName(String name) {
        if (name == null || name.isBlank()) {
            return "upload.bin";
        }
        String cleaned = name.replace('\\', '/');
        int slash = cleaned.lastIndexOf('/');
        if (slash >= 0) {
            cleaned = cleaned.substring(slash + 1);
        }
        cleaned = cleaned.trim();
        return cleaned.isEmpty() ? "upload.bin" : cleaned.substring(0, Math.min(200, cleaned.length()));
    }

    private static String extension(String contentType, String name) {
        if (name != null && name.contains(".")) {
            String ext = name.substring(name.lastIndexOf('.'));
            if (ext.length() <= 8) {
                return ext.toLowerCase(Locale.ROOT);
            }
        }
        return switch (contentType) {
            case "image/png" -> ".png";
            case "image/jpeg", "image/jpg" -> ".jpg";
            case "image/webp" -> ".webp";
            case "video/mp4" -> ".mp4";
            case "video/webm" -> ".webm";
            case "video/quicktime" -> ".mov";
            default -> ".bin";
        };
    }

}
