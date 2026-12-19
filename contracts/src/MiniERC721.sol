// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice Minimal zero-dependency ERC-721 + Base64 + uint256->string helper for on-chain SVG trophies.
abstract contract MiniERC721 {
    event Transfer(address indexed from, address indexed to, uint256 indexed tokenId);
    event Approval(address indexed owner, address indexed approved, uint256 indexed tokenId);
    event ApprovalForAll(address indexed owner, address indexed operator, bool approved);

    error ERC721InvalidOwner(address owner);
    error ERC721NonexistentToken(uint256 tokenId);
    error ERC721IncorrectOwner(address sender, uint256 tokenId, address owner);
    error ERC721InsufficientApproval(address operator, uint256 tokenId);
    error ERC721InvalidReceiver(address receiver);

    string public name;
    string public symbol;

    mapping(uint256 tokenId => address) private _owners;
    mapping(address owner => uint256) private _balances;
    mapping(uint256 tokenId => address) private _tokenApprovals;
    mapping(address owner => mapping(address operator => bool)) private _operatorApprovals;

    constructor(string memory name_, string memory symbol_) {
        name = name_;
        symbol = symbol_;
    }

    function supportsInterface(bytes4 interfaceId) public pure virtual returns (bool) {
        return
            interfaceId == 0x01ffc9a7 || // ERC165
            interfaceId == 0x80ac58cd || // ERC721
            interfaceId == 0x5b5e139f;   // ERC721Metadata
    }

    function balanceOf(address account) public view returns (uint256) {
        if (account == address(0)) revert ERC721InvalidOwner(address(0));
        return _balances[account];
    }

    function ownerOf(uint256 tokenId) public view returns (address account) {
        account = _owners[tokenId];
        if (account == address(0)) revert ERC721NonexistentToken(tokenId);
    }

    function tokenURI(uint256 tokenId) public view virtual returns (string memory);

    function approve(address to, uint256 tokenId) public {
        address account = ownerOf(tokenId);
        if (msg.sender != account && !_operatorApprovals[account][msg.sender]) {
            revert ERC721InsufficientApproval(msg.sender, tokenId);
        }
        _tokenApprovals[tokenId] = to;
        emit Approval(account, to, tokenId);
    }

    function getApproved(uint256 tokenId) public view returns (address) {
        _requireOwned(tokenId);
        return _tokenApprovals[tokenId];
    }

    function setApprovalForAll(address operator, bool approved) public {
        if (operator == address(0)) revert ERC721InvalidReceiver(address(0));
        _operatorApprovals[msg.sender][operator] = approved;
        emit ApprovalForAll(msg.sender, operator, approved);
    }

    function isApprovedForAll(address account, address operator) public view returns (bool) {
        return _operatorApprovals[account][operator];
    }

    function transferFrom(address from, address to, uint256 tokenId) public {
        if (to == address(0)) revert ERC721InvalidReceiver(address(0));
        address account = _requireOwned(tokenId);
        if (account != from) revert ERC721IncorrectOwner(from, tokenId, account);
        if (
            msg.sender != account &&
            _tokenApprovals[tokenId] != msg.sender &&
            !_operatorApprovals[account][msg.sender]
        ) {
            revert ERC721InsufficientApproval(msg.sender, tokenId);
        }
        delete _tokenApprovals[tokenId];
        unchecked {
            _balances[from] -= 1;
            _balances[to] += 1;
        }
        _owners[tokenId] = to;
        emit Transfer(from, to, tokenId);
    }

    function safeTransferFrom(address from, address to, uint256 tokenId) public {
        safeTransferFrom(from, to, tokenId, "");
    }

    function safeTransferFrom(address from, address to, uint256 tokenId, bytes memory data) public {
        transferFrom(from, to, tokenId);
        if (to.code.length > 0) {
            (bool ok, bytes memory ret) = to.call(
                abi.encodeWithSelector(0x150b7a02, msg.sender, from, tokenId, data)
            );
            if (!ok || ret.length < 4 || bytes4(ret) != 0x150b7a02) {
                revert ERC721InvalidReceiver(to);
            }
        }
    }

    function _requireOwned(uint256 tokenId) internal view returns (address account) {
        account = _owners[tokenId];
        if (account == address(0)) revert ERC721NonexistentToken(tokenId);
    }

    function _mintToken(address to, uint256 tokenId) internal {
        if (to == address(0)) revert ERC721InvalidReceiver(address(0));
        _owners[tokenId] = to;
        unchecked {
            _balances[to] += 1;
        }
        emit Transfer(address(0), to, tokenId);
    }
}

library OnChainCodec {
    bytes internal constant _B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

    function toString(uint256 value) internal pure returns (string memory) {
        if (value == 0) return "0";
        uint256 temp = value;
        uint256 digits;
        while (temp != 0) {
            digits++;
            temp /= 10;
        }
        bytes memory buffer = new bytes(digits);
        while (value != 0) {
            digits -= 1;
            buffer[digits] = bytes1(uint8(48 + (value % 10)));
            value /= 10;
        }
        return string(buffer);
    }

    function encodeBase64(bytes memory data) internal pure returns (string memory) {
        uint256 len = data.length;
        if (len == 0) return "";
        uint256 encodedLen = 4 * ((len + 2) / 3);
        bytes memory result = new bytes(encodedLen);
        bytes memory table = _B64;

        uint256 i = 0;
        uint256 j = 0;
        while (i + 3 <= len) {
            uint256 a = uint8(data[i]);
            uint256 b = uint8(data[i + 1]);
            uint256 c = uint8(data[i + 2]);
            uint256 triple = (a << 16) | (b << 8) | c;
            result[j]     = table[(triple >> 18) & 0x3F];
            result[j + 1] = table[(triple >> 12) & 0x3F];
            result[j + 2] = table[(triple >> 6)  & 0x3F];
            result[j + 3] = table[triple & 0x3F];
            i += 3;
            j += 4;
        }
        uint256 rem = len - i;
        if (rem == 1) {
            uint256 triple = uint256(uint8(data[i])) << 16;
            result[j]     = table[(triple >> 18) & 0x3F];
            result[j + 1] = table[(triple >> 12) & 0x3F];
            result[j + 2] = "=";
            result[j + 3] = "=";
        } else if (rem == 2) {
            uint256 triple = (uint256(uint8(data[i])) << 16) | (uint256(uint8(data[i + 1])) << 8);
            result[j]     = table[(triple >> 18) & 0x3F];
            result[j + 1] = table[(triple >> 12) & 0x3F];
            result[j + 2] = table[(triple >> 6)  & 0x3F];
            result[j + 3] = "=";
        }
        return string(result);
    }
}
